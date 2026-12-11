
from django.core.exceptions import ValidationError as DjangoValidationError
from django.contrib.auth import get_user_model
from django.shortcuts import get_object_or_404

from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.exceptions import PermissionDenied, ValidationError

from django.db.models import Q
from inventory.models import Vendor, Shelf, ShelfAllocation, Product
from django.db import models

from .models import (
    Order,
    RiderAssignment,
    CustomerPickup,
    CourierDispatch,
    OrderPayment,
)

from .serializers import (
    OrderSerializer,
    OrderCreateSerializer,
    RiderAssignmentSerializer,
    CustomerPickupSerializer,
    CourierDispatchSerializer,
    OrderPaymentSerializer,
)

from .services import (
    submit_order,
    accept_rider_assignment,
    start_delivery,
    complete_delivery,
    receive_customer_pickup,
    collect_customer_pickup,
    register_courier_dispatch,
    assign_courier_rider,
    record_courier_receipt,
    confirm_courier_dispatch,
    process_local_delivery_order,
    mark_local_delivery_ready,
    handover_order,
    record_order_payment,
    confirm_order_payment,
    reject_order_payment,
)

User = get_user_model()


# ==========================================
# MANAGEMENT DASHBOARD API
# ==========================================

class ManagementDashboardAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if request.user.role != "ADMIN":
            raise PermissionDenied(
                "Only management can access dashboard statistics."
            )

        # VENDOR STATISTICS
             # VENDOR STATISTICS
        total_vendors = Vendor.objects.count()

        active_vendors = Vendor.objects.filter(
    is_active=True
).count()

        # SHELF STATISTICS
        total_shelves = Shelf.objects.filter(
            is_active=True
        ).count()

        occupied_shelves = ShelfAllocation.objects.filter(
            allocation_end_date__isnull=True,
            shelf__is_active=True,
            vendor__is_active=True
        ).count()

        available_shelves = total_shelves - occupied_shelves

        # MONTHLY RENTAL
        monthly_rental = occupied_shelves * 2000

        # ORDER STATISTICS
        pending_orders = Order.objects.exclude(
            status__in=[
                Order.Status.COMPLETED,
                Order.Status.CANCELLED
            ]
        ).count()

        recent_orders = Order.objects.select_related(
            "vendor"
        ).order_by("-created_at")[:5]

        recent_orders_data = [
            {
                "id": order.id,
                "reference": order.order_reference,
                "vendor": order.vendor.business_name,
                "customer": order.customer_name,
                "fulfillment_method": order.get_fulfillment_method_display(),
                "status": order.get_status_display(),
                "created_at": order.created_at
            }
            for order in recent_orders
        ]

        # LOW STOCK ALERTS
        low_stock_products = Product.objects.filter(
            is_active=True,
            quantity__lte=models.F("low_stock_threshold")
        ).select_related("vendor").order_by("quantity")[:5]

        low_stock_data = [
            {
                "id": product.id,
                "name": product.name,
                "vendor": product.vendor.business_name,
                "quantity": product.quantity,
                "threshold": product.low_stock_threshold
            }
            for product in low_stock_products
        ]

        return Response({
            "statistics": {
                "total_vendors": total_vendors,
                "active_vendors": active_vendors,
                "occupied_shelves": occupied_shelves,
                "total_shelves": total_shelves,
                "available_shelves": available_shelves,
                "monthly_rental": monthly_rental,
                "pending_orders": pending_orders
            },
            "recent_orders": recent_orders_data,
            "low_stock_alerts": low_stock_data
        })

# ==========================================
# ORDER LIST AND CREATE
# ==========================================

class OrderListCreateAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user

        if user.role == "ADMIN":
            orders = Order.objects.all()

        elif user.role == "VENDOR":
            if not hasattr(user, "vendor_profile"):
                raise PermissionDenied(
                    "Your account has no vendor profile."
                )

            orders = Order.objects.filter(
                vendor=user.vendor_profile
            )

        else:
            raise PermissionDenied(
                "You are not permitted to view vendor orders."
            )

        serializer = OrderSerializer(
            orders.select_related("vendor", "created_by")
            .prefetch_related("items__product", "payments__recorded_by", "payments__confirmed_by"),
            many=True
        )

        return Response(serializer.data)

    def post(self, request):
        user = request.user

        if user.role != "VENDOR":
            raise PermissionDenied(
                "Only vendors can submit orders."
            )

        if not hasattr(user, "vendor_profile"):
            raise PermissionDenied(
                "Your account has no vendor profile."
            )

        serializer = OrderCreateSerializer(
            data=request.data
        )

        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        try:
            order = submit_order(
                vendor=user.vendor_profile,
                created_by=user,
                customer_name=data["customer_name"],
                customer_phone=data["customer_phone"],
                fulfillment_method=data["fulfillment_method"],
                items=data["items"],
                delivery_address=data.get(
                    "delivery_address", ""
                ),
                destination_city=data.get(
                    "destination_city", ""
                ),
                notes=data.get("notes", ""),
                reported_amount_paid=data.get("reported_amount_paid", 0),
                reported_payment_method=data.get("reported_payment_method"),
                reported_transaction_reference=data.get(
                    "reported_transaction_reference", ""
                ),
                reported_payment_collected_by=data.get(
                    "reported_payment_collected_by"
                ),
                balance_collection_by=data.get(
                    "balance_collection_by", Order.CollectionParty.VENDOR
                ),
                expected_payment_method=data.get(
                    "expected_payment_method", ""
                ),
            )

        except DjangoValidationError as exc:
            raise ValidationError(
                getattr(exc, "message_dict", None)
                or exc.messages
            )

        return Response(
            OrderSerializer(order).data,
            status=status.HTTP_201_CREATED
        )


# ==========================================
# INDIVIDUAL ORDER DETAIL
# ==========================================

class OrderDetailAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, order_id):
        user = request.user

        if user.role == "ADMIN":
            orders = Order.objects.all()

        elif user.role == "VENDOR":
            if not hasattr(user, "vendor_profile"):
                raise PermissionDenied(
                    "Your account has no vendor profile."
                )

            orders = Order.objects.filter(
                vendor=user.vendor_profile
            )

        else:
            raise PermissionDenied(
                "You are not permitted to view this order."
            )

        order = get_object_or_404(
            orders.select_related("vendor", "created_by")
            .prefetch_related("items__product", "payments__recorded_by", "payments__confirmed_by"),
            id=order_id
        )

        serializer = OrderSerializer(order)

        return Response(serializer.data)


# ==========================================
# MANAGEMENT ORDER ACTIONS
# ==========================================

class OrderManagementActionAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, order_id, action):
        if request.user.role != "ADMIN":
            raise PermissionDenied(
                "Only management can process orders."
            )

        order = get_object_or_404(Order, id=order_id)

        try:
            if action == "process":
                order = process_local_delivery_order(
                    order_id=order.id,
                    processed_by=request.user
                )

            elif action == "ready":
                order = mark_local_delivery_ready(
                    order_id=order.id,
                    processed_by=request.user
                )

            elif action == "handover":
                order = handover_order(
                    order_id=order.id,
                    processed_by=request.user
                )

            else:
                raise ValidationError("Invalid order action.")

        except DjangoValidationError as exc:
            raise ValidationError(exc.messages)

        order.refresh_from_db()

        return Response(OrderSerializer(order).data)

# ==========================================
# RIDER ASSIGNMENTS
# ==========================================

class RiderListAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if request.user.role != "ADMIN":
            raise PermissionDenied("Only management can view riders.")

        riders = User.objects.filter(
            role="RIDER",
            is_active=True
        ).order_by("username")

        return Response([
            {
                "id": rider.id,
                "username": rider.username,
                "phone_number": rider.phone_number
            }
            for rider in riders
        ])
    
class RiderAssignmentListCreateAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user

        if user.role == "ADMIN":
            assignments = RiderAssignment.objects.all()

        elif user.role == "RIDER":
            assignments = RiderAssignment.objects.filter(
                rider=user
            )

        elif user.role == "VENDOR":
            if not hasattr(user, "vendor_profile"):
                raise PermissionDenied(
                    "Your account has no vendor profile."
                )

            assignments = RiderAssignment.objects.filter(
                order__vendor=user.vendor_profile
            )

        else:
            raise PermissionDenied(
                "You cannot view rider assignments."
            )

        assignments = assignments.select_related(
            "order", "rider", "assigned_by"
        )

        serializer = RiderAssignmentSerializer(
            assignments,
            many=True
        )

        return Response(serializer.data)

    def post(self, request):
        if request.user.role != "ADMIN":
            raise PermissionDenied(
                "Only management can assign riders."
            )

        order_id = request.data.get("order")
        rider_id = request.data.get("rider")

        if not order_id or not rider_id:
            raise ValidationError(
                "Both order and rider are required."
            )

        order = get_object_or_404(
            Order,
            id=order_id
        )

        rider = get_object_or_404(
            User,
            id=rider_id,
            role="RIDER"
        )

        if order.fulfillment_method != Order.FulfillmentMethod.LOCAL_DELIVERY:
            raise ValidationError(
                "Riders can only be assigned to local delivery orders."
            )

        active_assignment = RiderAssignment.objects.filter(
            order=order,
            status__in=[
                RiderAssignment.Status.ASSIGNED,
                RiderAssignment.Status.ACCEPTED,
                RiderAssignment.Status.PICKED_UP,
                RiderAssignment.Status.IN_TRANSIT,
            ]
        ).exists()

        if active_assignment:
            raise ValidationError(
                "This order already has an active rider assignment."
            )

        assignment = RiderAssignment(
            order=order,
            rider=rider,
            assigned_by=request.user,
        )

        try:
            assignment.full_clean()
            assignment.save()

        except DjangoValidationError as exc:
            raise ValidationError(exc.messages)

        return Response(
            RiderAssignmentSerializer(assignment).data,
            status=status.HTTP_201_CREATED
        )


# ==========================================
# RIDER DELIVERY ACTIONS
# ==========================================

class RiderAssignmentActionAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, assignment_id, action):
        user = request.user

        if user.role != "RIDER":
            raise PermissionDenied(
                "Only riders can update delivery assignments."
            )

        assignment = get_object_or_404(
            RiderAssignment,
            id=assignment_id,
            rider=user
        )

        try:
            if action == "accept":
                assignment = accept_rider_assignment(
                    assignment.id,
                    user
                )

            elif action == "start":
                assignment = start_delivery(
                    assignment.id,
                    user
                )

            elif action == "complete":
                assignment = complete_delivery(
                    assignment.id,
                    user,
                    request.data.get("delivery_notes", "")
                )

            else:
                raise ValidationError(
                    "Invalid delivery action."
                )

        except DjangoValidationError as exc:
            raise ValidationError(exc.messages)

        return Response(
            RiderAssignmentSerializer(assignment).data
        )


# ==========================================
# CUSTOMER PICKUPS
# ==========================================

class CustomerPickupListCreateAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user

        if user.role == "ADMIN":
            pickups = CustomerPickup.objects.all()

        elif user.role == "VENDOR":
            if not hasattr(user, "vendor_profile"):
                raise PermissionDenied(
                    "Your account has no vendor profile."
                )

            pickups = CustomerPickup.objects.filter(
                order__vendor=user.vendor_profile
            )

        else:
            raise PermissionDenied(
                "You cannot view customer pickup records."
            )

        serializer = CustomerPickupSerializer(
            pickups.select_related(
                "order", "received_by"
            ).prefetch_related(
                "order__items__product"
            ),
            many=True
        )

        return Response(serializer.data)

    def post(self, request):
        if request.user.role != "ADMIN":
            raise PermissionDenied(
                "Only management can receive customer parcels."
            )

        order_id = request.data.get("order_id")

        if not order_id:
            raise ValidationError(
                "Order ID is required."
            )

        try:
            pickup = receive_customer_pickup(
                order_id=order_id,
                received_by=request.user,
            )

        except DjangoValidationError as exc:
            raise ValidationError(exc.messages)

        return Response(
            CustomerPickupSerializer(pickup).data,
            status=status.HTTP_201_CREATED
        )


# ==========================================
# CUSTOMER PICKUP COLLECTION
# ==========================================

class CustomerPickupCollectAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pickup_id):
        if request.user.role != "ADMIN":
            raise PermissionDenied(
                "Only management can release customer parcels."
            )

        pickup = get_object_or_404(
            CustomerPickup,
            id=pickup_id
        )

        try:
            pickup = collect_customer_pickup(
                pickup_id=pickup.id,
                collected_by=request.user,
            )

            pickup.refresh_from_db()

        except DjangoValidationError as exc:
            raise ValidationError(exc.messages)

        return Response(
            CustomerPickupSerializer(pickup).data
        )


# ==========================================
# COURIER DISPATCHES
# ==========================================

class CourierDispatchListCreateAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user

        if user.role == "ADMIN":
            dispatches = CourierDispatch.objects.all()

        elif user.role == "VENDOR":
            if not hasattr(user, "vendor_profile"):
                raise PermissionDenied(
                    "Your account has no vendor profile."
                )

            dispatches = CourierDispatch.objects.filter(
                order__vendor=user.vendor_profile
            )

        elif user.role == "RIDER":
            dispatches = CourierDispatch.objects.filter(
                rider=user
            )

        else:
            raise PermissionDenied(
                "You cannot view courier dispatch records."
            )

        serializer = CourierDispatchSerializer(
            dispatches.select_related(
                "order", "rider", "recorded_by"
            ),
            many=True
        )

        return Response(serializer.data)

    def post(self, request):
        if request.user.role != "ADMIN":
            raise PermissionDenied(
                "Only management can register courier dispatches."
            )

        required_fields = [
            "order_id",
            "courier_name",
            "destination_city",
            "courier_cost",
        ]

        for field in required_fields:
            if field not in request.data:
                raise ValidationError(
                    {field: "This field is required."}
                )

        try:
            dispatch = register_courier_dispatch(
                order_id=request.data["order_id"],
                courier_name=request.data["courier_name"],
                destination_city=request.data["destination_city"],
                courier_cost=request.data["courier_cost"],
                recorded_by=request.user,
                notes=request.data.get("notes", ""),
            )

        except DjangoValidationError as exc:
            raise ValidationError(exc.messages)

        return Response(
            CourierDispatchSerializer(dispatch).data,
            status=status.HTTP_201_CREATED
        )


# ==========================================
# COURIER DISPATCH ACTIONS
# ==========================================

class CourierDispatchActionAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, dispatch_id, action):
        user = request.user

        if user.role != "ADMIN":
            raise PermissionDenied(
                "Only management can perform courier dispatch actions."
            )

        dispatch = get_object_or_404(
            CourierDispatch,
            id=dispatch_id
        )

        try:
            if action == "assign":
                rider_id = request.data.get("rider_id")

                if not rider_id:
                    raise ValidationError(
                        "Rider ID is required."
                    )

                rider = get_object_or_404(
                    User,
                    id=rider_id,
                    role="RIDER"
                )

                dispatch = assign_courier_rider(
                    dispatch.id,
                    rider
                )

            elif action == "receipt":
                receipt_reference = request.data.get(
                    "receipt_reference"
                )

                if not receipt_reference:
                    raise ValidationError(
                        "Courier receipt reference is required."
                    )

                dispatch = record_courier_receipt(
                    dispatch.id,
                    receipt_reference,
                    user
                )

            elif action == "confirm":
                dispatch = confirm_courier_dispatch(
                    dispatch.id,
                    user
                )

                dispatch.refresh_from_db()

            else:
                raise ValidationError(
                    "Invalid courier dispatch action."
                )

        except DjangoValidationError as exc:
            raise ValidationError(exc.messages)

        return Response(
            CourierDispatchSerializer(dispatch).data
        )


# ==========================================
# ORDER PAYMENTS
# ==========================================

class OrderPaymentListCreateAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user

        if user.role == "ADMIN":
            payments = OrderPayment.objects.all()
        elif user.role == "VENDOR":
            if not hasattr(user, "vendor_profile"):
                raise PermissionDenied("Your account has no vendor profile.")
            payments = OrderPayment.objects.filter(
                order__vendor=user.vendor_profile
            )
        elif user.role == "RIDER":
            payments = OrderPayment.objects.filter(
                order__rider_assignments__rider=user
            ).distinct()
        else:
            raise PermissionDenied("You cannot view order payments.")

        payments = payments.select_related(
            "order", "recorded_by", "confirmed_by"
        ).order_by("-recorded_at")

        return Response(OrderPaymentSerializer(payments, many=True).data)

    def post(self, request):
        user = request.user
        order_id = request.data.get("order")

        if not order_id:
            raise ValidationError({"order": "Order ID is required."})

        order = get_object_or_404(Order.objects.select_related("vendor"), id=order_id)

        if user.role == "VENDOR":
            if not hasattr(user, "vendor_profile") or order.vendor_id != user.vendor_profile.id:
                raise PermissionDenied("You can only record payments for your own orders.")
            collected_by_party = Order.CollectionParty.VENDOR

        elif user.role == "RIDER":
            assigned = RiderAssignment.objects.filter(
                order=order,
                rider=user,
                status__in=[
                    RiderAssignment.Status.ASSIGNED,
                    RiderAssignment.Status.ACCEPTED,
                    RiderAssignment.Status.PICKED_UP,
                    RiderAssignment.Status.IN_TRANSIT,
                ],
            ).exists()
            if not assigned:
                raise PermissionDenied("You can only record payments for orders assigned to you.")
            collected_by_party = Order.CollectionParty.RIDER

        elif user.role == "ADMIN":
            collected_by_party = request.data.get(
                "collected_by_party", Order.CollectionParty.SHELFSPACE
            )

        else:
            raise PermissionDenied("You cannot record order payments.")

        try:
            payment = record_order_payment(
                order_id=order.id,
                amount=request.data.get("amount"),
                payment_method=request.data.get("payment_method"),
                collected_by_party=collected_by_party,
                recorded_by=user,
                transaction_reference=request.data.get("transaction_reference", ""),
                notes=request.data.get("notes", ""),
            )
        except DjangoValidationError as exc:
            raise ValidationError(
                getattr(exc, "message_dict", None) or exc.messages
            )

        payment = OrderPayment.objects.select_related(
            "order", "recorded_by", "confirmed_by"
        ).get(id=payment.id)

        return Response(
            OrderPaymentSerializer(payment).data,
            status=status.HTTP_201_CREATED,
        )


class OrderPaymentActionAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, payment_id, action):
        if request.user.role != "ADMIN":
            raise PermissionDenied("Only management can confirm or reject payments.")

        payment = get_object_or_404(OrderPayment, id=payment_id)

        try:
            if action == "confirm":
                payment = confirm_order_payment(
                    payment_id=payment.id,
                    confirmed_by=request.user,
                )
            elif action == "reject":
                payment = reject_order_payment(
                    payment_id=payment.id,
                    rejected_by=request.user,
                    reason=request.data.get("reason", ""),
                )
            else:
                raise ValidationError("Invalid payment action.")
        except DjangoValidationError as exc:
            raise ValidationError(
                getattr(exc, "message_dict", None) or exc.messages
            )

        payment = OrderPayment.objects.select_related(
            "order", "recorded_by", "confirmed_by"
        ).get(id=payment.id)

        return Response(OrderPaymentSerializer(payment).data)

