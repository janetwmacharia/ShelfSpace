import logging
from decimal import Decimal, InvalidOperation

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Sum
from django.db.models.functions import TruncMonth
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_date
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt

from rest_framework import generics, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAdminUser, IsAuthenticated, AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Expense, MpesaTransaction
from .serializers import ExpenseSerializer
from .daraja import initiate_stk_push, query_stk_push,DarajaSTKPushUnknownOutcome

from rentals.models import RentalInvoice, RentalPayment
from fulfillment.models import Order, OrderPayment
from fulfillment.services import (
    record_order_payment,
    confirm_order_payment,
    reject_order_payment,
)

logger = logging.getLogger(__name__)

class FinanceSummaryAPIView(APIView):
    """
    Provides financial summaries with optional date filtering.
    """
    permission_classes = [IsAdminUser]

    def get(self, request):

        zero = Decimal("0.00")

        # Read optional date filters
        start_date = request.query_params.get("start_date")
        end_date = request.query_params.get("end_date")

        # Validate dates
        if start_date:
            start_date = parse_date(start_date)

            if not start_date:
                return Response(
                    {"error": "Invalid start_date. Use YYYY-MM-DD."},
                    status=status.HTTP_400_BAD_REQUEST
                )

        if end_date:
            end_date = parse_date(end_date)

            if not end_date:
                return Response(
                    {"error": "Invalid end_date. Use YYYY-MM-DD."},
                    status=status.HTTP_400_BAD_REQUEST
                )

        if start_date and end_date and start_date > end_date:
            return Response(
                {"error": "Start date cannot be after end date."},
                status=status.HTTP_400_BAD_REQUEST
            )

        # 1. Filter rental payments by payment date
        rental_payments = RentalPayment.objects.all()

        if start_date:
            rental_payments = rental_payments.filter(
                payment_date__gte=start_date
            )

        if end_date:
            rental_payments = rental_payments.filter(
                payment_date__lte=end_date
            )

        confirmed_rental_income = (
            rental_payments
            .filter(status=RentalPayment.Status.CONFIRMED)
            .aggregate(total=Sum("amount"))["total"] or zero
        )

        pending_rental_payments = (
            rental_payments
            .filter(status=RentalPayment.Status.PENDING)
            .aggregate(total=Sum("amount"))["total"] or zero
        )

        # 2. Filter expenses by expense date
        expenses = Expense.objects.all()

        if start_date:
            expenses = expenses.filter(expense_date__gte=start_date)

        if end_date:
            expenses = expenses.filter(expense_date__lte=end_date)

        total_expenses = (
            expenses.aggregate(total=Sum("amount"))["total"] or zero
        )

        # 3. Calculate net operating position
        net_operating_position = (
            confirmed_rental_income - total_expenses
        )

        # 4. Expense breakdown by category
        expense_breakdown = []

        category_labels = dict(Expense.Category.choices)

        category_totals = (
            expenses
            .values("category")
            .annotate(total=Sum("amount"))
            .order_by("category")
        )

        for item in category_totals:
            expense_breakdown.append({
                "category": item["category"],
                "category_label": category_labels.get(
                    item["category"],
                    item["category"]
                ),
                "total": item["total"],
            })


        # 4B. Monthly rental income and expense comparison

        monthly_data = {}

        monthly_rentals = (
            rental_payments
            .filter(status=RentalPayment.Status.CONFIRMED)
            .annotate(month=TruncMonth("payment_date"))
            .values("month")
            .annotate(total=Sum("amount"))
            .order_by("month")
        )

        monthly_expenses = (
            expenses
            .annotate(month=TruncMonth("expense_date"))
            .values("month")
            .annotate(total=Sum("amount"))
            .order_by("month")
        )

        for item in monthly_rentals:
            month_key = item["month"].strftime("%Y-%m")

            monthly_data[month_key] = {
                "month": month_key,
                "rental_income": item["total"],
                "expenses": zero,
            }

        for item in monthly_expenses:
            month_key = item["month"].strftime("%Y-%m")

            if month_key not in monthly_data:
                monthly_data[month_key] = {
                    "month": month_key,
                    "rental_income": zero,
                    "expenses": zero,
                }

            monthly_data[month_key]["expenses"] = item["total"]

        monthly_trend = [
            monthly_data[month]
            for month in sorted(monthly_data)
        ]

        # 5. Current outstanding rental invoice balances
        # This is a current snapshot, not date-filtered.
        outstanding_rental_balance = sum(
            (invoice.balance for invoice in RentalInvoice.objects.all()),
            zero
        )

        # 6. Filter customer order collections by recording date
        order_payments = OrderPayment.objects.all()

        if start_date:
            order_payments = order_payments.filter(
                recorded_at__date__gte=start_date
            )

        if end_date:
            order_payments = order_payments.filter(
                recorded_at__date__lte=end_date
            )

        confirmed_order_collections = (
            order_payments
            .filter(status=OrderPayment.Status.CONFIRMED)
            .aggregate(total=Sum("amount"))["total"] or zero
        )

        pending_order_collections = (
            order_payments
            .filter(status=OrderPayment.Status.PENDING)
            .aggregate(total=Sum("amount"))["total"] or zero
        )

        # 7. Current outstanding customer order balances
        # These are also current snapshots, not date-filtered.
        outstanding_order_balances = zero

        orders = Order.objects.exclude(
            status=Order.Status.CANCELLED
        ).prefetch_related("items", "payments")

        for order in orders:
            order_total = sum(
                (
                    item.quantity * item.unit_price
                    for item in order.items.all()
                ),
                zero
            )

            amount_paid = sum(
                (
                    payment.amount
                    for payment in order.payments.all()
                    if payment.status == OrderPayment.Status.CONFIRMED
                ),
                zero
            )

            balance = order_total - amount_paid

            if balance > zero:
                outstanding_order_balances += balance

        return Response({
            "start_date": start_date,
            "end_date": end_date,

            "confirmed_rental_income": confirmed_rental_income,
            "total_expenses": total_expenses,
            "net_operating_position": net_operating_position,

            "pending_rental_payments": pending_rental_payments,
            "outstanding_rental_balance": outstanding_rental_balance,

            "expense_breakdown": expense_breakdown,

            "confirmed_order_collections": confirmed_order_collections,
            "pending_order_collections": pending_order_collections,
            "outstanding_order_balances": outstanding_order_balances,
            "monthly_trend": monthly_trend,
        })

class ExpenseListCreateAPIView(generics.ListCreateAPIView):
    """
    Allows administrators to view and record business expenses.
    Supports filtering expense history by date.
    """

    serializer_class = ExpenseSerializer
    permission_classes = [IsAdminUser]

    def get_queryset(self):
        queryset = Expense.objects.select_related(
            "recorded_by"
        ).all()

        start_date = self.request.query_params.get("start_date")
        end_date = self.request.query_params.get("end_date")

        if start_date:
            parsed_start = parse_date(start_date)

            if not parsed_start:
                return Expense.objects.none()

            queryset = queryset.filter(
                expense_date__gte=parsed_start
            )

        if end_date:
            parsed_end = parse_date(end_date)

            if not parsed_end:
                return Expense.objects.none()

            queryset = queryset.filter(
                expense_date__lte=parsed_end
            )

        return queryset

    def perform_create(self, serializer):
        serializer.save(recorded_by=self.request.user)

class MpesaSTKPushAPIView(APIView):
    """Create a rental/order payment and request a Daraja STK Push."""
    permission_classes = [IsAuthenticated]

    def post(self, request):
        user = request.user
        payment_type = str(request.data.get("payment_type", "")).upper()
        phone = request.data.get("phone")
        raw_amount = request.data.get("amount")

        if payment_type not in ("RENTAL", "ORDER"):
            return Response(
                {"error": "Payment type must be RENTAL or ORDER."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            amount = Decimal(str(raw_amount))
            if (
                not amount.is_finite()
                or amount != amount.to_integral_value()
                or amount < 1
            ):
                raise ValueError
        except (InvalidOperation, TypeError, ValueError):
            return Response(
                {"error": "Enter a valid whole-number payment amount."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not phone:
            return Response(
                {"error": "A customer phone number is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        rental_payment = None
        order_payment = None
        mpesa = None
        stk_request_started = False

        try:
            if payment_type == "RENTAL":
                invoice_id = request.data.get("invoice")
                if not invoice_id:
                    return Response(
                        {"error": "Invoice ID is required."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                invoice = get_object_or_404(
                    RentalInvoice.objects.select_related("vendor__user"),
                    pk=invoice_id,
                )

                if user.role != "ADMIN" and (
                    user.role != "VENDOR" or invoice.vendor.user_id != user.id
                ):
                    raise PermissionDenied(
                        "You can only pay your own rental invoices."
                    )

                if amount > invoice.balance:
                    raise ValidationError(
                        {"amount": "Payment exceeds the outstanding rental balance."}
                    )

                rental_payment = RentalPayment(
                    invoice=invoice,
                    amount=amount,
                    payment_method=RentalPayment.PaymentMethod.MPESA,
                    payment_source=RentalPayment.PaymentSource.DARAJA,
                    status=RentalPayment.Status.PENDING,
                    received_by=user,
                    notes="M-Pesa STK Push initiated.",
                )
                rental_payment.full_clean()
                rental_payment.save()
                account_reference = f"RENT{invoice.pk}"
                description = "ShelfSpace Rent"

            else:
                order_id = request.data.get("order")
                if not order_id:
                    return Response(
                        {"error": "Order ID is required."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                order = get_object_or_404(
                    Order.objects.select_related("vendor"),
                    pk=order_id,
                )

                if user.role == "VENDOR":
                    if (
                        not hasattr(user, "vendor_profile")
                        or order.vendor_id != user.vendor_profile.id
                    ):
                        raise PermissionDenied(
                            "You can only initiate payments for your own orders."
                        )
                elif user.role == "RIDER":
                    assigned = order.rider_assignments.filter(
                        rider=user,
                        status__in=["ASSIGNED", "ACCEPTED", "PICKED_UP", "IN_TRANSIT"],
                    ).exists()
                    if not assigned:
                        raise PermissionDenied("You are not assigned to this order.")
                elif user.role != "ADMIN":
                    raise PermissionDenied("You cannot initiate this payment.")

                order_payment = record_order_payment(
                    order_id=order.id,
                    amount=amount,
                    payment_method=Order.PaymentMethod.MPESA,
                    collected_by_party=Order.CollectionParty.SHELFSPACE,
                    recorded_by=user,
                    payment_source=OrderPayment.PaymentSource.DARAJA,
                    notes="M-Pesa STK Push initiated.",
                )
                account_reference = f"ORDER{order.pk}"
                description = "ShelfSpace Order"

            # Persist local records before making the external request.
            mpesa = MpesaTransaction.objects.create(
                transaction_type=payment_type,
                rental_payment=rental_payment,
                order_payment=order_payment,
                phone_number=str(phone),
                amount=amount,
                status=MpesaTransaction.Status.INITIATED,
                result_description="STK Push request is being submitted.",
            )

            stk_request_started = True
            stk_response = initiate_stk_push(
                phone=phone,
                amount=amount,
                account_reference=account_reference,
                transaction_desc=description,
            )

            response_code = str(stk_response.get("ResponseCode", ""))
            checkout_id = stk_response.get("CheckoutRequestID")

            # A non-zero Daraja ResponseCode is an explicit rejection.
            if response_code and response_code != "0":
                rejection_message = stk_response.get(
                    "ResponseDescription", "Safaricom rejected the STK request."
                )
                mpesa.status = MpesaTransaction.Status.FAILED
                mpesa.result_code = response_code
                mpesa.result_description = rejection_message
                mpesa.verified_at = timezone.now()
                mpesa.save()

                if rental_payment:
                    rental_payment.status = RentalPayment.Status.REJECTED
                    rental_payment.save(update_fields=["status"])
                if order_payment:
                    reject_order_payment(
                        payment_id=order_payment.id,
                        rejected_by=None,
                        reason=rejection_message,
                        verified_by_daraja=True,
                    )

                return Response(
                    {"error": rejection_message, "status": mpesa.status},
                    status=status.HTTP_502_BAD_GATEWAY,
                )

            # ResponseCode 0 without a CheckoutRequestID is ambiguous. Keep
            # the payment reserved for reconciliation; do not invite retry.
            if response_code != "0" or not checkout_id:
                mpesa.result_description = (
                    "Safaricom response was incomplete. Payment remains pending "
                    "while the transaction is reconciled."
                )
                mpesa.save(update_fields=["result_description", "updated_at"])
                return Response(
                    {
                        "message": "The payment request could not be fully confirmed. Please do not retry yet.",
                        "transaction_id": str(mpesa.transaction_id),
                        "status": mpesa.status,
                    },
                    status=status.HTTP_202_ACCEPTED,
                )

            mpesa.merchant_request_id = stk_response.get("MerchantRequestID", "")
            mpesa.checkout_request_id = checkout_id
            mpesa.status = MpesaTransaction.Status.PENDING
            mpesa.result_description = stk_response.get("ResponseDescription", "")
            mpesa.save(
                update_fields=[
                    "merchant_request_id", "checkout_request_id", "status",
                    "result_description", "updated_at",
                ]
            )

            return Response(
                {
                    "message": "STK Push sent. Check your phone and enter your M-Pesa PIN.",
                    "transaction_id": str(mpesa.transaction_id),
                    "checkout_request_id": mpesa.checkout_request_id,
                    "customer_message": stk_response.get("CustomerMessage", ""),
                    "status": mpesa.status,
                },
                status=status.HTTP_201_CREATED,
            )

        except DarajaSTKPushUnknownOutcome as error:
            logger.warning(
                "STK Push outcome unknown for transaction %s: %s",
                mpesa.transaction_id if mpesa else "unknown",
                error,
            )
            if mpesa:
                mpesa.result_description = (
                    "Safaricom may have received the STK request. Awaiting reconciliation; "
                    "do not submit another payment yet."
                )
                mpesa.save(update_fields=["result_description", "updated_at"])
            return Response(
                {
                    "message": "The payment request may have reached Safaricom. Check your phone and do not retry until its status is checked.",
                    "transaction_id": str(mpesa.transaction_id) if mpesa else None,
                    "status": mpesa.status if mpesa else "INITIATED",
                },
                status=status.HTTP_202_ACCEPTED,
            )

        except (ValidationError, DjangoValidationError) as error:
            # Validation happens before the STK request. Release any local
            # reservation created while validating the payment.
            if mpesa:
                mpesa.delete()
            if rental_payment and rental_payment.pk:
                rental_payment.delete()
            if order_payment and order_payment.pk:
                order_payment.delete()
            detail = (
                error.detail
                if hasattr(error, "detail")
                else getattr(error, "message_dict", None) or error.messages
            )
            return Response({"error": detail}, status=status.HTTP_400_BAD_REQUEST)

        except Exception:
            logger.exception("M-Pesa STK Push initiation failed.")

            # Once the external request has started, an unexpected error is
            # not proof of rejection. Preserve the pending records for review.
            if stk_request_started and mpesa:
                mpesa.result_description = (
                    "An error occurred after submitting the STK request. "
                    "Its outcome is unknown; reconciliation is required."
                )
                mpesa.save(update_fields=["result_description", "updated_at"])
                return Response(
                    {
                        "message": "The payment outcome is being checked. Do not retry yet.",
                        "transaction_id": str(mpesa.transaction_id),
                        "status": mpesa.status,
                    },
                    status=status.HTTP_202_ACCEPTED,
                )

            # Errors before contacting Safaricom are safe to release.
            if mpesa:
                mpesa.status = MpesaTransaction.Status.FAILED
                mpesa.result_description = "STK request could not be submitted."
                mpesa.verified_at = timezone.now()
                mpesa.save()
            if rental_payment and rental_payment.pk:
                rental_payment.status = RentalPayment.Status.REJECTED
                rental_payment.save(update_fields=["status"])
            if order_payment and order_payment.pk:
                try:
                    reject_order_payment(
                        payment_id=order_payment.id,
                        rejected_by=None,
                        reason="STK request could not be submitted.",
                        verified_by_daraja=True,
                    )
                except Exception:
                    logger.exception("Could not release failed order payment.")
            return Response(
                {"error": "Unable to prepare the M-Pesa payment. Please try again."},
                status=status.HTTP_502_BAD_GATEWAY,
            )


@method_decorator(csrf_exempt, name="dispatch")
class MpesaCallbackAPIView(APIView):
    """Receive and process Safaricom STK Push callbacks."""
    permission_classes = [AllowAny]

    def post(self, request):
        callback = request.data.get("Body", {}).get("stkCallback", {})
        checkout_id = callback.get("CheckoutRequestID")
        if not checkout_id:
            logger.warning("M-Pesa callback missing CheckoutRequestID.")
            return Response({"ResultCode": 0, "ResultDesc": "Accepted"})

        callback_result = callback.get("ResultCode")
        callback_result_text = str(callback_result) if callback_result is not None else ""
        metadata_items = callback.get("CallbackMetadata", {}).get("Item", [])
        details = {
            item.get("Name"): item.get("Value")
            for item in metadata_items
            if isinstance(item, dict) and item.get("Name")
        }

        with transaction.atomic():
            mpesa = (
                MpesaTransaction.objects.select_for_update()
                .filter(checkout_request_id=checkout_id)
                .first()
            )
            if not mpesa:
                logger.warning("Unknown M-Pesa CheckoutRequestID: %s", checkout_id)
                return Response({"ResultCode": 0, "ResultDesc": "Accepted"})

            if mpesa.status in (MpesaTransaction.Status.SUCCESS, MpesaTransaction.Status.FAILED):
                return Response({"ResultCode": 0, "ResultDesc": "Already processed"})

            callback_merchant_id = callback.get("MerchantRequestID")
            if (
                mpesa.merchant_request_id
                and callback_merchant_id
                and str(callback_merchant_id) != str(mpesa.merchant_request_id)
            ):
                logger.error("M-Pesa MerchantRequestID mismatch for %s", checkout_id)
                return Response({"ResultCode": 0, "ResultDesc": "Accepted"})

            mpesa.callback_payload = request.data
            mpesa.result_code = callback_result_text
            mpesa.result_description = str(callback.get("ResultDesc", ""))

            if callback_result_text == "0":
                try:
                    paid_amount = Decimal(str(details["Amount"]))
                    receipt = str(details["MpesaReceiptNumber"]).strip()
                except (KeyError, TypeError, ValueError, InvalidOperation):
                    logger.error("Successful M-Pesa callback lacks amount or receipt: %s", checkout_id)
                    mpesa.save(update_fields=["callback_payload", "result_code", "result_description", "updated_at"])
                    return Response({"ResultCode": 0, "ResultDesc": "Accepted; awaiting reconciliation"})

                if paid_amount != mpesa.amount or not receipt:
                    logger.error("M-Pesa amount/receipt mismatch for %s", checkout_id)
                    mpesa.save(update_fields=["callback_payload", "result_code", "result_description", "updated_at"])
                    return Response({"ResultCode": 0, "ResultDesc": "Accepted; awaiting reconciliation"})

                if mpesa.transaction_type == MpesaTransaction.TransactionType.RENTAL:
                    payment = RentalPayment.objects.select_for_update().get(pk=mpesa.rental_payment_id)
                    if payment.status != RentalPayment.Status.PENDING:
                        logger.error("Rental payment %s is not pending during callback.", payment.pk)
                        return Response({"ResultCode": 0, "ResultDesc": "Accepted"})
                    payment.status = RentalPayment.Status.CONFIRMED
                    payment.transaction_reference = receipt
                    payment.confirmed_at = timezone.now()
                    payment.save(update_fields=["status", "transaction_reference", "confirmed_at"])
                    payment.invoice.update_status()

                elif mpesa.transaction_type == MpesaTransaction.TransactionType.ORDER:
                    payment = OrderPayment.objects.select_for_update().get(pk=mpesa.order_payment_id)
                    if payment.status != OrderPayment.Status.PENDING:
                        logger.error("Order payment %s is not pending during callback.", payment.pk)
                        return Response({"ResultCode": 0, "ResultDesc": "Accepted"})
                    payment.transaction_reference = receipt
                    payment.save(update_fields=["transaction_reference"])
                    confirm_order_payment(
                        payment_id=payment.id,
                        confirmed_by=None,
                        verified_by_daraja=True,
                    )
                else:
                    logger.error("Unknown M-Pesa transaction type for %s", checkout_id)
                    return Response({"ResultCode": 0, "ResultDesc": "Accepted"})

                mpesa.status = MpesaTransaction.Status.SUCCESS
                mpesa.receipt_number = receipt
                mpesa.verified_at = timezone.now()

            else:
                failure_description = str(callback.get("ResultDesc", "M-Pesa payment failed."))
                if mpesa.transaction_type == MpesaTransaction.TransactionType.RENTAL:
                    payment = RentalPayment.objects.select_for_update().get(pk=mpesa.rental_payment_id)
                    if payment.status == RentalPayment.Status.PENDING:
                        payment.status = RentalPayment.Status.REJECTED
                        payment.save(update_fields=["status"])
                elif mpesa.transaction_type == MpesaTransaction.TransactionType.ORDER:
                    payment = OrderPayment.objects.select_for_update().get(pk=mpesa.order_payment_id)
                    if payment.status == OrderPayment.Status.PENDING:
                        reject_order_payment(
                            payment_id=payment.id,
                            rejected_by=None,
                            reason=failure_description,
                            verified_by_daraja=True,
                        )
                mpesa.status = MpesaTransaction.Status.FAILED
                mpesa.verified_at = timezone.now()

            mpesa.save()

        return Response({"ResultCode": 0, "ResultDesc": "Accepted"})
