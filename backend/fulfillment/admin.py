from django.contrib import admin

from .models import (
    Order,
    OrderItem,
    RiderAssignment,
    CustomerPickup,
    CourierDispatch,
    OrderPayment,
)


@admin.register(Order)
class OrderAdmin(admin.ModelAdmin):
    list_display = (
        "order_reference",
        "vendor",
        "customer_name",
        "fulfillment_method",
        "status",
        "created_at",
    )
    search_fields = (
        "order_reference",
        "customer_name",
    )
    list_filter = (
        "status",
        "fulfillment_method",
        "created_at",
    )


@admin.register(OrderItem)
class OrderItemAdmin(admin.ModelAdmin):
    list_display = (
        "order",
        "product",
        "quantity",
        "unit_price",
        "subtotal",
    )


@admin.register(OrderPayment)
class OrderPaymentAdmin(admin.ModelAdmin):
    list_display = (
        "order",
        "amount",
        "payment_method",
        "collected_by_party",
        "status",
        "recorded_by",
        "recorded_at",
    )

    list_filter = (
        "status",
        "payment_method",
        "collected_by_party",
    )

    search_fields = (
        "order__order_reference",
        "transaction_reference",
    )

    readonly_fields = (
        "recorded_at",
        "confirmed_at",
    )


@admin.register(RiderAssignment)
class RiderAssignmentAdmin(admin.ModelAdmin):
    list_display = (
        "order",
        "rider",
        "status",
        "assigned_at",
    )

    list_filter = ("status",)


@admin.register(CustomerPickup)
class CustomerPickupAdmin(admin.ModelAdmin):
    list_display = (
        "pickup_reference",
        "order",
        "status",
        "received_by",
        "received_at",
        "collected_by",
    )

    list_filter = ("status",)


@admin.register(CourierDispatch)
class CourierDispatchAdmin(admin.ModelAdmin):
    list_display = (
        "order",
        "courier_name",
        "destination_city",
        "dispatch_receipt_reference",
        "status",
        "created_at",
    )

    list_filter = ("status", "courier_name")