from django.contrib import admin
from .models import Expense, MpesaTransaction


@admin.register(Expense)
class ExpenseAdmin(admin.ModelAdmin):
    list_display = (
        "description",
        "category",
        "amount",
        "payment_method",
        "expense_date",
        "recorded_by",
    )

    list_filter = ("category", "payment_method", "expense_date")
    search_fields = ("description", "payee", "reference")


@admin.register(MpesaTransaction)
class MpesaTransactionAdmin(admin.ModelAdmin):
    list_display = (
        "transaction_id",
        "transaction_type",
        "phone_number",
        "amount",
        "status",
        "receipt_number",
        "created_at",
    )

    list_filter = ("transaction_type", "status", "created_at")
    search_fields = (
        "phone_number",
        "receipt_number",
        "checkout_request_id",
    )

    readonly_fields = (
        "transaction_id",
        "created_at",
        "updated_at",
    )