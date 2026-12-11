
from django.db import models
from django.conf import settings
from django.core.validators import MinValueValidator
from django.utils import timezone
from decimal import Decimal
import uuid


class Expense(models.Model):

    class Category(models.TextChoices):
        RENT = "RENT", "Rent"
        SALARIES = "SALARIES", "Salaries"
        TRANSPORT = "TRANSPORT", "Transport"
        UTILITIES = "UTILITIES", "Utilities"
        INTERNET = "INTERNET", "Internet"
        MARKETING = "MARKETING", "Marketing"
        PACKAGING = "PACKAGING", "Packaging"
        MAINTENANCE = "MAINTENANCE", "Maintenance"
        SUPPLIES = "SUPPLIES", "Office Supplies"
        OTHER = "OTHER", "Other"

    class PaymentMethod(models.TextChoices):
        MPESA = "MPESA", "M-Pesa"
        CASH = "CASH", "Cash"
        BANK = "BANK", "Bank Transfer"
        OTHER = "OTHER", "Other"

    description = models.CharField(max_length=255)

    category = models.CharField(
        max_length=20,
        choices=Category.choices,
        default=Category.OTHER
    )

    amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[
            MinValueValidator(Decimal("0.01"))
        ]
    )

    payment_method = models.CharField(
        max_length=15,
        choices=PaymentMethod.choices,
        default=PaymentMethod.MPESA
    )

    expense_date = models.DateField(
        default=timezone.localdate
    )

    payee = models.CharField(
        max_length=150,
        blank=True
    )

    reference = models.CharField(
        max_length=100,
        blank=True
    )

    notes = models.TextField(blank=True)

    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="recorded_expenses"
    )

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-expense_date", "-created_at"]
        verbose_name = "Business Expense"
        verbose_name_plural = "Business Expenses"

    def __str__(self):
        return f"{self.description} - KSh {self.amount}"

class MpesaTransaction(models.Model):

    class TransactionType(models.TextChoices):
        RENTAL = "RENTAL", "Rental Payment"
        ORDER = "ORDER", "Order Payment"

    class Status(models.TextChoices):
        INITIATED = "INITIATED", "Initiated"
        PENDING = "PENDING", "Pending"
        SUCCESS = "SUCCESS", "Successful"
        FAILED = "FAILED", "Failed"

    transaction_id = models.UUIDField(
        default=uuid.uuid4,
        unique=True,
        editable=False
    )

    transaction_type = models.CharField(
        max_length=10,
        choices=TransactionType.choices
    )

    rental_payment = models.OneToOneField(
        "rentals.RentalPayment",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="mpesa_transaction"
    )

    order_payment = models.OneToOneField(
        "fulfillment.OrderPayment",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="mpesa_transaction"
    )

    phone_number = models.CharField(max_length=15)

    amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("1.00"))]
    )

    merchant_request_id = models.CharField(
        max_length=100,
        blank=True
    )

    checkout_request_id = models.CharField(
        max_length=100,
        unique=True,
        null=True,
        blank=True
    )

    receipt_number = models.CharField(
        max_length=50,
        blank=True
    )

    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.INITIATED
    )

    result_code = models.CharField(
        max_length=10,
        blank=True
    )

    result_description = models.TextField(blank=True)

    created_at = models.DateTimeField(auto_now_add=True)

    updated_at = models.DateTimeField(auto_now=True)

    callback_payload = models.JSONField(null=True, blank=True)
    verified_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.CheckConstraint(
                condition=(
                    models.Q(
                        rental_payment__isnull=False,
                        order_payment__isnull=True
                    )
                    |
                    models.Q(
                        rental_payment__isnull=True,
                        order_payment__isnull=False
                    )
                ),
                name="mpesa_exactly_one_payment"
            )
        ]

    def __str__(self):
        return f"{self.transaction_type} - {self.amount} - {self.status}"


