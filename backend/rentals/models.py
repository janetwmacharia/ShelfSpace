
from django.db import models
from django.conf import settings
from django.core.validators import MinValueValidator
from django.core.exceptions import ValidationError
from django.utils import timezone
from decimal import Decimal


class RentalInvoice(models.Model):

    class Status(models.TextChoices):
        UNPAID = "UNPAID", "Unpaid"
        PARTIALLY_PAID = "PARTIALLY_PAID", "Partially Paid"
        PAID = "PAID", "Paid"

    vendor = models.ForeignKey(
        "inventory.Vendor",
        on_delete=models.PROTECT,
        related_name="rental_invoices"
    )

    period_start = models.DateField()
    period_end = models.DateField()

    shelf_count = models.PositiveIntegerField()

    rate_per_shelf = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=Decimal("2000.00")
    )

    total_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2
    )

    due_date = models.DateField()

    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.UNPAID
    )

    notes = models.TextField(blank=True)

    issued_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-period_start"]
        constraints = [
            models.UniqueConstraint(
                fields=["vendor", "period_start", "period_end"],
                name="unique_vendor_rental_invoice_period"
            )
        ]

    @property
    def amount_paid(self):
        total = self.payments.filter(
            status=RentalPayment.Status.CONFIRMED
        ).aggregate(
            total=models.Sum("amount")
        )["total"]

        return total or Decimal("0.00")

    @property
    def balance(self):
        return self.total_amount - self.amount_paid

    def update_status(self):
        paid = self.amount_paid

        if paid >= self.total_amount:
            self.status = self.Status.PAID
        elif paid > Decimal("0.00"):
            self.status = self.Status.PARTIALLY_PAID
        else:
            self.status = self.Status.UNPAID

        self.save(update_fields=["status"])

    def __str__(self):
        return (
            f"{self.vendor.business_name} - "
            f"{self.period_start.strftime('%B %Y')}"
        )



class RentalPayment(models.Model):

    class PaymentMethod(models.TextChoices):
        MPESA = "MPESA", "M-Pesa"
        CASH = "CASH", "Cash"
        BANK = "BANK", "Bank Transfer"
        OTHER = "OTHER", "Other"

    class PaymentSource(models.TextChoices):
        MANUAL = "MANUAL", "Manual Payment"
        DARAJA = "DARAJA", "Daraja STK Push"

    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending Confirmation"
        CONFIRMED = "CONFIRMED", "Confirmed"
        REJECTED = "REJECTED", "Rejected"

    invoice = models.ForeignKey(
        RentalInvoice,
        on_delete=models.PROTECT,
        related_name="payments"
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

    payment_source = models.CharField(
        max_length=10,
        choices=PaymentSource.choices,
        default=PaymentSource.MANUAL
    )

    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PENDING
    )

    transaction_reference = models.CharField(
        max_length=100,
        blank=True
    )

    payment_date = models.DateField(
        default=timezone.localdate
    )

    received_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="recorded_rental_payments"
    )

    confirmed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="confirmed_rental_payments",
        null=True,
        blank=True
    )

    confirmed_at = models.DateTimeField(
        null=True,
        blank=True
    )

    notes = models.TextField(blank=True)

    created_at = models.DateTimeField(auto_now_add=True)

    def clean(self):
        super().clean()

        if self.invoice_id and self.amount:
            existing_payments = self.invoice.payments.exclude(
                pk=self.pk
            ).filter(
                status__in=[
                    self.Status.PENDING,
                    self.Status.CONFIRMED
                ]
            ).aggregate(
                total=models.Sum("amount")
            )["total"] or Decimal("0.00")

            if existing_payments + self.amount > self.invoice.total_amount:
                raise ValidationError({
                    "amount": (
                        "Payment cannot exceed the outstanding "
                        "invoice balance."
                    )
                })

        if (
            self.payment_method == self.PaymentMethod.MPESA
            and self.payment_source == self.PaymentSource.MANUAL
            and not (self.transaction_reference or "").strip()
        ):
            raise ValidationError({
                "transaction_reference": (
                    "An M-Pesa transaction reference is required."
                )
            })

    def __str__(self):
        return (
            f"{self.invoice.vendor.business_name} - "
            f"KSh {self.amount} - {self.status}"
        )
