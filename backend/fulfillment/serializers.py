
from decimal import Decimal

from rest_framework import serializers

from .models import (
    Order,
    OrderItem,
    OrderPayment,
    RiderAssignment,
    CustomerPickup,
    CourierDispatch,
)


class OrderItemInputSerializer(serializers.Serializer):
    product_id = serializers.IntegerField()
    quantity = serializers.IntegerField(min_value=1)


class OrderItemSerializer(serializers.ModelSerializer):
    subtotal = serializers.ReadOnlyField()

    class Meta:
        model = OrderItem
        fields = [
            "id",
            "product",
            "quantity",
            "unit_price",
            "subtotal",
        ]
        read_only_fields = fields


class OrderPaymentSerializer(serializers.ModelSerializer):
    order = serializers.IntegerField(
        source="order.id",
        read_only=True,
    )

    order_reference = serializers.CharField(
        source="order.order_reference",
        read_only=True,
    )

    vendor_name = serializers.CharField(
        source="order.vendor.business_name",
        read_only=True,
    )

    customer_name = serializers.CharField(
        source="order.customer_name",
        read_only=True,
    )

    recorded_by_username = serializers.CharField(
        source="recorded_by.username",
        read_only=True,
    )

    confirmed_by_username = serializers.CharField(
        source="confirmed_by.username",
        read_only=True,
        allow_null=True,
    )

    class Meta:
        model = OrderPayment
        fields = [
            "id",
            "order",
            "order_reference",
            "vendor_name",
            "customer_name",
            "amount",
            "payment_method",
            "collected_by_party",
            "status",
            "transaction_reference",
            "recorded_by",
            "recorded_by_username",
            "confirmed_by",
            "confirmed_by_username",
            "recorded_at",
            "confirmed_at",
            "notes",
        ]
        read_only_fields = fields

class OrderSerializer(serializers.ModelSerializer):
    items = OrderItemSerializer(many=True, read_only=True)

    payments = OrderPaymentSerializer(many=True, read_only=True)

    vendor_name = serializers.CharField(
        source="vendor.business_name",
        read_only=True,
    )

    order_total = serializers.SerializerMethodField()

    amount_paid = serializers.SerializerMethodField()

    pending_payment_amount = serializers.SerializerMethodField()

    balance_due = serializers.SerializerMethodField()

    payment_status = serializers.SerializerMethodField()

    def get_order_total(self, obj):
        return sum(
            (item.subtotal for item in obj.items.all()),
            Decimal("0.00"),
        )

    def get_amount_paid(self, obj):
        return sum(
            (
                payment.amount
                for payment in obj.payments.all()
                if payment.status == OrderPayment.Status.CONFIRMED
            ),
            Decimal("0.00"),
        )

    def get_pending_payment_amount(self, obj):
        return sum(
            (
                payment.amount
                for payment in obj.payments.all()
                if payment.status == OrderPayment.Status.PENDING
            ),
            Decimal("0.00"),
        )

    def get_balance_due(self, obj):
        return max(
            Decimal("0.00"),
            self.get_order_total(obj) - self.get_amount_paid(obj),
        )

    def get_payment_status(self, obj):
        total = self.get_order_total(obj)
        paid = self.get_amount_paid(obj)
        pending = self.get_pending_payment_amount(obj)

        if paid >= total and total > 0:
            return "PAID"

        if paid > 0:
            return "PARTIALLY_PAID"

        if pending > 0:
            return "PENDING_CONFIRMATION"

        return "UNPAID"

    class Meta:
        model = Order
        fields = [
            "id",
            "order_reference",
            "vendor",
            "vendor_name",
            "created_by",
            "customer_name",
            "customer_phone",
            "fulfillment_method",
            "status",
            "delivery_address",
            "destination_city",
            "notes",
            "balance_collection_by",
            "expected_payment_method",
            "items",
            "order_total",
            "amount_paid",
            "pending_payment_amount",
            "balance_due",
            "payment_status",
            "payments",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields


class OrderCreateSerializer(serializers.Serializer):
    customer_name = serializers.CharField(max_length=150)

    customer_phone = serializers.CharField(max_length=15)

    fulfillment_method = serializers.ChoiceField(
        choices=Order.FulfillmentMethod.choices
    )

    delivery_address = serializers.CharField(
        max_length=255,
        required=False,
        allow_blank=True,
    )

    destination_city = serializers.CharField(
        max_length=100,
        required=False,
        allow_blank=True,
    )

    notes = serializers.CharField(
        required=False,
        allow_blank=True,
    )

    # Initial payment reported by the vendor.
    reported_amount_paid = serializers.DecimalField(
        max_digits=10,
        decimal_places=2,
        min_value=Decimal("0.00"),
        required=False,
        default=Decimal("0.00"),
    )

    reported_payment_method = serializers.ChoiceField(
        choices=Order.PaymentMethod.choices,
        required=False,
        allow_null=True,
    )

    reported_transaction_reference = serializers.CharField(
        max_length=100,
        required=False,
        allow_blank=True,
    )

    reported_payment_collected_by = serializers.ChoiceField(
        choices=Order.CollectionParty.choices,
        required=False,
        allow_null=True,
    )

    # Who should collect the remaining balance?
    balance_collection_by = serializers.ChoiceField(
        choices=Order.CollectionParty.choices,
        required=False,
        default=Order.CollectionParty.VENDOR,
    )

    expected_payment_method = serializers.ChoiceField(
        choices=Order.PaymentMethod.choices,
        required=False,
        allow_blank=True,
        default="",
    )

    items = OrderItemInputSerializer(many=True)

    def validate(self, attrs):
        amount_paid = attrs.get(
            "reported_amount_paid",
            Decimal("0.00"),
        )

        payment_method = attrs.get("reported_payment_method")

        transaction_reference = attrs.get(
            "reported_transaction_reference",
            "",
        )

        collected_by = attrs.get(
            "reported_payment_collected_by"
        )

        if amount_paid > 0 and not payment_method:
            raise serializers.ValidationError({
                "reported_payment_method":
                "Select the payment method for the reported payment."
            })

        if amount_paid == 0 and (
            payment_method or transaction_reference or collected_by
        ):
            raise serializers.ValidationError({
                "reported_amount_paid":
                "Enter an amount greater than zero when providing payment details."
            })

        if payment_method == Order.PaymentMethod.MPESA:
            if not transaction_reference.strip():
                raise serializers.ValidationError({
                    "reported_transaction_reference":
                    "Enter the M-Pesa transaction reference."
                })

        return attrs


class RiderAssignmentSerializer(serializers.ModelSerializer):
    rider_username = serializers.CharField(
        source="rider.username",
        read_only=True
    )

    order_reference = serializers.CharField(
        source="order.order_reference",
        read_only=True
    )

    customer_name = serializers.CharField(
        source="order.customer_name",
        read_only=True
    )

    customer_phone = serializers.CharField(
        source="order.customer_phone",
        read_only=True
    )

    delivery_address = serializers.CharField(
        source="order.delivery_address",
        read_only=True
    )

    class Meta:
        model = RiderAssignment
        fields = [
            "id",
            "order",
            "order_reference",
            "customer_name",
            "customer_phone",
            "delivery_address",
            "rider",
            "rider_username",
            "assigned_by",
            "status",
            "assigned_at",
            "picked_up_at",
            "delivered_at",
            "delivery_notes",
        ]
        read_only_fields = fields


class CustomerPickupSerializer(serializers.ModelSerializer):
    order_reference = serializers.CharField(
        source="order.order_reference",
        read_only=True
    )

    customer_name = serializers.CharField(
        source="order.customer_name",
        read_only=True
    )

    customer_phone = serializers.CharField(
        source="order.customer_phone",
        read_only=True
    )

    vendor_name = serializers.CharField(
        source="order.vendor.business_name",
        read_only=True
    )

    class Meta:
        model = CustomerPickup
        fields = [
            "id",
            "order",
            "order_reference",
            "customer_name",
            "customer_phone",
            "vendor_name",
            "pickup_reference",
            "status",
            "received_by",
            "received_at",
            "collected_by",
            "collected_at",
            "collection_notes",
        ]
        read_only_fields = fields


class CourierDispatchSerializer(serializers.ModelSerializer):
    order_reference = serializers.CharField(
        source="order.order_reference",
        read_only=True
    )

    rider_username = serializers.CharField(
        source="rider.username",
        read_only=True
    )

    customer_name = serializers.CharField(
        source="order.customer_name",
        read_only=True
    )

    customer_phone = serializers.CharField(
        source="order.customer_phone",
        read_only=True
    )

    class Meta:
        model = CourierDispatch
        fields = [
            "id",
            "order",
            "order_reference",
            "customer_name",
            "customer_phone",
            "courier_name",
            "destination_city",
            "rider",
            "rider_username",
            "status",
            "dispatch_receipt_reference",
            "courier_cost",
            "dispatched_at",
            "recorded_by",
            "notes",
            "created_at",
        ]
        read_only_fields = fields
