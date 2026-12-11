
from django.contrib import admin
from .models import RentalInvoice, RentalPayment


class RentalPaymentInline(admin.TabularInline):
    model = RentalPayment
    extra = 0
    readonly_fields = ("created_at",)


@admin.register(RentalInvoice)
class RentalInvoiceAdmin(admin.ModelAdmin):
    list_display = (
        "vendor",
        "period_start",
        "period_end",
        "shelf_count",
        "total_amount",
        "status",
        "due_date",
    )

    list_filter = ("status", "period_start")
    search_fields = ("vendor__business_name",)
    inlines = [RentalPaymentInline]


@admin.register(RentalPayment)
class RentalPaymentAdmin(admin.ModelAdmin):
    list_display = (
        "invoice",
        "amount",
        "payment_method",
        "transaction_reference",
        "payment_date",
        "received_by",
    )

    list_filter = ("payment_method", "payment_date")
    search_fields = (
        "invoice__vendor__business_name",
        "transaction_reference",
    )
