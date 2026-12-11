
import uuid

from django.db import models
from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator

from inventory.models import Vendor, Product

class Order(models.Model):

    class FulfillmentMethod(models.TextChoices):
        LOCAL_DELIVERY = "LOCAL_DELIVERY", "Local Delivery"
        CUSTOMER_PICKUP = "CUSTOMER_PICKUP", "Customer Pickup"
        COURIER = "COURIER", "Upcountry Courier"

    class Status(models.TextChoices):
        SUBMITTED = "SUBMITTED", "Submitted"
        PROCESSING = "PROCESSING", "Processing"
        READY = "READY", "Ready for Collection/Dispatch"
        OUT_FOR_DELIVERY = "OUT_FOR_DELIVERY", "Out for Delivery"
        DISPATCHED = "DISPATCHED", "Dispatched to Courier"
        COMPLETED = "COMPLETED", "Completed"
        CANCELLED = "CANCELLED", "Cancelled"

    class CollectionParty(models.TextChoices):
        VENDOR = "VENDOR", "Vendor"
        RIDER = "RIDER", "ShelfSpace Rider"
        SHELFSPACE = "SHELFSPACE", "ShelfSpace Management"

    class PaymentMethod(models.TextChoices):
        MPESA = "MPESA", "M-Pesa"
        CASH = "CASH", "Cash"
        BANK = "BANK", "Bank Transfer"

    order_reference = models.CharField(
        max_length=30,
        unique=True,
        editable=False
    )

    vendor = models.ForeignKey(
        Vendor,
        on_delete=models.PROTECT,
        related_name="orders"
    )

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="created_orders"
    )

    customer_name = models.CharField(max_length=150)

    customer_phone = models.CharField(max_length=15)

    fulfillment_method = models.CharField(
        max_length=25,
        choices=FulfillmentMethod.choices
    )

    status = models.CharField(
        max_length=25,
        choices=Status.choices,
        default=Status.SUBMITTED
    )

    delivery_address = models.CharField(
        max_length=255,
        blank=True
    )

    destination_city = models.CharField(
        max_length=100,
        blank=True
    )

    notes = models.TextField(blank=True)

    balance_collection_by = models.CharField(
        max_length=20,
        choices=CollectionParty.choices,
        default=CollectionParty.VENDOR,
    )

    expected_payment_method = models.CharField(
        max_length=20,
        choices=PaymentMethod.choices,
        blank=True,
    )

    created_at = models.DateTimeField(auto_now_add=True)

    updated_at = models.DateTimeField(auto_now=True)

    def save(self, *args, **kwargs):
        if not self.order_reference:
            self.order_reference = (
                f"SS-{uuid.uuid4().hex[:10].upper()}"
            )

        super().save(*args, **kwargs)

    def clean(self):
        super().clean()

        if (
            self.fulfillment_method
            == self.FulfillmentMethod.LOCAL_DELIVERY
            and not self.delivery_address
        ):
            raise ValidationError({
                "delivery_address":
                "A delivery address is required for local delivery."
            })

        if (
            self.fulfillment_method
            == self.FulfillmentMethod.COURIER
            and not self.destination_city
        ):
            raise ValidationError({
                "destination_city":
                "A destination city is required for courier dispatch."
            })

    def __str__(self):
        return f"{self.order_reference} - {self.customer_name}"

    class Meta:
        ordering = ["-created_at"]
        verbose_name = "Customer Order"
        verbose_name_plural = "Customer Orders"


class OrderItem(models.Model):

    order = models.ForeignKey(
        Order,
        on_delete=models.CASCADE,
        related_name="items"
    )

    product = models.ForeignKey(
        Product,
        on_delete=models.PROTECT,
        related_name="order_items"
    )

    quantity = models.PositiveIntegerField(
        validators=[MinValueValidator(1)]
    )

    unit_price = models.DecimalField(
        max_digits=10,
        decimal_places=2
    )

    def clean(self):
        super().clean()

        if self.order_id and self.product_id:
            if self.order.vendor_id != self.product.vendor_id:
                raise ValidationError(
                    "The product must belong to the order's vendor."
                )

    @property
    def subtotal(self):
        return self.quantity * self.unit_price

    def __str__(self):
        return f"{self.product.name} - {self.order.order_reference}"

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["order", "product"],
                name="unique_product_per_order"
            )
        ]
        verbose_name = "Order Item"
        verbose_name_plural = "Order Items"


class RiderAssignment(models.Model):

    class Status(models.TextChoices):
        ASSIGNED = "ASSIGNED", "Assigned"
        ACCEPTED = "ACCEPTED", "Accepted"
        PICKED_UP = "PICKED_UP", "Order Picked Up"
        IN_TRANSIT = "IN_TRANSIT", "In Transit"
        DELIVERED = "DELIVERED", "Delivered"
        FAILED = "FAILED", "Delivery Failed"
        CANCELLED = "CANCELLED", "Cancelled"

    order = models.ForeignKey(
        Order,
        on_delete=models.PROTECT,
        related_name="rider_assignments"
    )

    rider = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="rider_assignments"
    )

    assigned_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="created_rider_assignments"
    )

    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.ASSIGNED
    )

    assigned_at = models.DateTimeField(auto_now_add=True)

    picked_up_at = models.DateTimeField(null=True, blank=True)

    delivered_at = models.DateTimeField(null=True, blank=True)

    delivery_notes = models.TextField(blank=True)

    def clean(self):
        super().clean()

        if self.rider_id and self.rider.role != "RIDER":
            raise ValidationError(
                "Only users with the RIDER role can be assigned deliveries."
            )

        if (
            self.order_id
            and self.order.fulfillment_method
            != Order.FulfillmentMethod.LOCAL_DELIVERY
        ):
            raise ValidationError(
                "Riders can only be assigned to local delivery orders."
            )

    def __str__(self):
        return f"{self.order.order_reference} - {self.rider.username}"

    class Meta:
        ordering = ["-assigned_at"]


class CustomerPickup(models.Model):

    class Status(models.TextChoices):
        AWAITING_COLLECTION = "AWAITING_COLLECTION", "Awaiting Collection"
        COLLECTED = "COLLECTED", "Collected"
        CANCELLED = "CANCELLED", "Cancelled"

    order = models.OneToOneField(
        Order,
        on_delete=models.PROTECT,
        related_name="customer_pickup"
    )

    pickup_reference = models.CharField(
        max_length=30,
        unique=True,
        editable=False
    )

    status = models.CharField(
        max_length=25,
        choices=Status.choices,
        default=Status.AWAITING_COLLECTION
    )

    received_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="received_pickups"
    )

    received_at = models.DateTimeField(auto_now_add=True)

    collected_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="released_pickups"
    )

    collected_at = models.DateTimeField(
        null=True,
        blank=True
    )

    collection_notes = models.TextField(blank=True)

    def save(self, *args, **kwargs):
        if not self.pickup_reference:
            self.pickup_reference = (
                f"PU-{uuid.uuid4().hex[:10].upper()}"
            )

        super().save(*args, **kwargs)

    def clean(self):
        super().clean()

        if (
            self.order_id
            and self.order.fulfillment_method
            != Order.FulfillmentMethod.CUSTOMER_PICKUP
        ):
            raise ValidationError(
                "This record is only for customer pickup orders."
            )

    def __str__(self):
        return self.pickup_reference

    class Meta:
        ordering = ["-received_at"]


class CourierDispatch(models.Model):

    class Status(models.TextChoices):
        AWAITING_DISPATCH = "AWAITING_DISPATCH", "Awaiting Dispatch"
        ASSIGNED_TO_RIDER = "ASSIGNED_TO_RIDER", "Assigned to Rider"
        AT_COURIER = "AT_COURIER", "At Courier Office"
        DISPATCHED = "DISPATCHED", "Dispatched"
        CANCELLED = "CANCELLED", "Cancelled"

    order = models.OneToOneField(
        Order,
        on_delete=models.PROTECT,
        related_name="courier_dispatch"
    )

    courier_name = models.CharField(max_length=150)

    destination_city = models.CharField(max_length=100)

    rider = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="courier_dispatches",
        null=True,
        blank=True
    )

    status = models.CharField(
        max_length=25,
        choices=Status.choices,
        default=Status.AWAITING_DISPATCH
    )

    dispatch_receipt_reference = models.CharField(
        max_length=100,
        blank=True
    )

    courier_cost = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        validators=[MinValueValidator(0)]
    )

    dispatched_at = models.DateTimeField(
        null=True,
        blank=True
    )

    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="recorded_courier_dispatches"
    )

    notes = models.TextField(blank=True)

    created_at = models.DateTimeField(auto_now_add=True)

    def clean(self):
        super().clean()

        if (
            self.order_id
            and self.order.fulfillment_method
            != Order.FulfillmentMethod.COURIER
        ):
            raise ValidationError(
                "Courier dispatches are only for courier orders."
            )

        if self.rider_id and self.rider.role != "RIDER":
            raise ValidationError(
                "Only users with the RIDER role can handle courier dispatches."
            )

    def __str__(self):
        return f"{self.order.order_reference} - {self.courier_name}"

    class Meta:
        ordering = ["-created_at"]


class OrderPayment(models.Model):
    """A payment or reported payment made towards a customer order."""

    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending Confirmation"
        CONFIRMED = "CONFIRMED", "Confirmed"
        REJECTED = "REJECTED", "Rejected"

    class PaymentSource(models.TextChoices):
        MANUAL = "MANUAL", "Manual Payment"
        DARAJA = "DARAJA", "Daraja STK Push"

    order = models.ForeignKey(
        Order,
        on_delete=models.PROTECT,
        related_name="payments"
    )

    amount = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        validators=[MinValueValidator(0.01)]
    )

    payment_method = models.CharField(
        max_length=20,
        choices=Order.PaymentMethod.choices
    )

    payment_source = models.CharField(
        max_length=10,
        choices=PaymentSource.choices,
        default=PaymentSource.MANUAL
    )

    collected_by_party = models.CharField(
        max_length=20,
        choices=Order.CollectionParty.choices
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

    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="recorded_order_payments"
    )

    confirmed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="confirmed_order_payments",
        null=True,
        blank=True
    )

    recorded_at = models.DateTimeField(auto_now_add=True)

    confirmed_at = models.DateTimeField(
        null=True,
        blank=True
    )

    notes = models.TextField(blank=True)

    def __str__(self):
        return (
            f"{self.order.order_reference} - "
            f"KSh {self.amount} - {self.status}"
        )

    class Meta:
        ordering = ["-recorded_at"]
        verbose_name = "Order Payment"
        verbose_name_plural = "Order Payments"
