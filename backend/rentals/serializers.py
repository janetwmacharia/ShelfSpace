from rest_framework import serializers

from .models import RentalInvoice, RentalPayment

class RentalPaymentSerializer(serializers.ModelSerializer):
    received_by_username = serializers.CharField(
        source="received_by.username",
        read_only=True
    )

    confirmed_by_username = serializers.CharField(
        source="confirmed_by.username",
        read_only=True,
        allow_null=True
    )

    class Meta:
        model = RentalPayment
        fields = [
            "id",
            "invoice",
            "amount",
            "payment_method",
            "status",
            "transaction_reference",
            "payment_date",
            "received_by",
            "received_by_username",
            "confirmed_by",
            "confirmed_by_username",
            "confirmed_at",
            "notes",
            "created_at",
        ]

        read_only_fields = [
            "id",
            "status",
            "received_by",
            "received_by_username",
            "confirmed_by",
            "confirmed_by_username",
            "confirmed_at",
            "created_at",
        ]

class RentalInvoiceSerializer(serializers.ModelSerializer):
    vendor_name = serializers.CharField(
        source="vendor.business_name",
        read_only=True
    )
    amount_paid = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        read_only=True
    )
    balance = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        read_only=True
    )
    payments = RentalPaymentSerializer(many=True, read_only=True)

    class Meta:
        model = RentalInvoice
        fields = [
            "id",
            "vendor",
            "vendor_name",
            "period_start",
            "period_end",
            "shelf_count",
            "rate_per_shelf",
            "total_amount",
            "amount_paid",
            "balance",
            "due_date",
            "status",
            "notes",
            "issued_at",
            "payments",
        ]
        read_only_fields = [
            "id",
            "vendor_name",
            "amount_paid",
            "balance",
            "status",
            "issued_at",
            "payments",
        ]