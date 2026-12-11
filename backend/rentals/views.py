from datetime import date
from django.core.exceptions import ValidationError
from django.db.models import Sum
from rest_framework import generics, status
from rest_framework.permissions import IsAuthenticated, IsAdminUser
from rest_framework.response import Response
from rest_framework.views import APIView
from django.shortcuts import get_object_or_404
from django.utils import timezone
from .models import RentalInvoice, RentalPayment
from .serializers import RentalInvoiceSerializer, RentalPaymentSerializer
from .services import generate_monthly_rental_invoices
from .models import RentalPayment
from .serializers import RentalPaymentSerializer

class RentalInvoiceListAPIView(generics.ListAPIView):
    serializer_class = RentalInvoiceSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        user = self.request.user

        queryset = RentalInvoice.objects.select_related(
            "vendor"
        ).prefetch_related("payments")

        if user.is_staff:
            return queryset

        if user.role == "VENDOR":
            return queryset.filter(vendor__user=user)

        return queryset.none()


class GenerateRentalInvoicesAPIView(APIView):
    permission_classes = [IsAdminUser]

    def post(self, request):
        period_start = request.data.get("period_start")
        period_end = request.data.get("period_end")

        if not period_start or not period_end:
            return Response(
                {"error": "Both period_start and period_end are required."},
                status=status.HTTP_400_BAD_REQUEST
            )

        try:
            start_date = date.fromisoformat(period_start)
            end_date = date.fromisoformat(period_end)

            results = generate_monthly_rental_invoices(
                start_date,
                end_date
            )

        except (ValueError, TypeError):
            return Response(
                {"error": "Enter valid dates in YYYY-MM-DD format."},
                status=status.HTTP_400_BAD_REQUEST
            )

        created_count = sum(
            1 for result in results if result["created"]
        )

        return Response({
            "message": "Rental invoice generation completed.",
            "created_count": created_count,
            "existing_count": len(results) - created_count,
            "invoices": RentalInvoiceSerializer(
                [result["invoice"] for result in results],
                many=True
            ).data
        })


class RentalPaymentListCreateAPIView(generics.ListCreateAPIView):
    serializer_class = RentalPaymentSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        user = self.request.user

        queryset = RentalPayment.objects.select_related(
            "invoice",
            "invoice__vendor",
            "received_by"
        )

        if user.is_staff:
            return queryset

        if user.role == "VENDOR":
            return queryset.filter(invoice__vendor__user=user)

        return queryset.none()

    def get_permissions(self):
        if self.request.method == "POST":
            return [IsAdminUser()]
        return super().get_permissions()

    def perform_create(self, serializer):
        payment = RentalPayment(
            **serializer.validated_data,
            received_by=self.request.user
        )

        try:
            payment.full_clean()
        except ValidationError as error:
            from rest_framework.exceptions import ValidationError as APIValidationError
            raise APIValidationError(
                error.message_dict if hasattr(error, "message_dict")
                else error.messages
            )

        payment.save()
        payment.invoice.update_status()
        serializer.instance = payment


class RentalPaymentVerificationAPIView(APIView):
    permission_classes = [IsAdminUser]

    def post(self, request, payment_id, action):
        payment = get_object_or_404(
            RentalPayment,
            pk=payment_id
        )

        if payment.status != RentalPayment.Status.PENDING:
            return Response(
                {"error": "Only pending payments can be reviewed."},
                status=status.HTTP_400_BAD_REQUEST
            )

        # Daraja payments must be processed through the Safaricom callback.
        if payment.payment_source == RentalPayment.PaymentSource.DARAJA:
            return Response(
                {
                    "error": (
                        "Daraja payments cannot be manually confirmed "
                        "or rejected. They must be processed through "
                        "Safaricom transaction verification."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST
            )

        if action == "confirm":
            payment.status = RentalPayment.Status.CONFIRMED
            payment.confirmed_by = request.user
            payment.confirmed_at = timezone.now()
            message = "Rental payment confirmed successfully."

        elif action == "reject":
            payment.status = RentalPayment.Status.REJECTED

            reason = request.data.get("notes", "").strip()
            if reason:
                payment.notes = (
                    f"{payment.notes}\nRejection reason: {reason}"
                    if payment.notes else f"Rejection reason: {reason}"
                )

            message = "Rental payment rejected."

        else:
            return Response(
                {"error": "Invalid action. Use confirm or reject."},
                status=status.HTTP_400_BAD_REQUEST
            )

        payment.save()
        payment.invoice.update_status()

        return Response({
            "message": message,
            "payment": RentalPaymentSerializer(payment).data,
            "invoice_status": payment.invoice.status,
            "invoice_balance": payment.invoice.balance,
        })
