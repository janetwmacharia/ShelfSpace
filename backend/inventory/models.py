
from django.conf import settings
from django.db import models
from django.core.exceptions import ValidationError


# ==========================================
# VENDOR
# ==========================================

class Vendor(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="vendor_profile"
    )

    business_name = models.CharField(max_length=150)
    business_phone = models.CharField(max_length=15)
    business_email = models.EmailField(blank=True)
    business_address = models.CharField(max_length=255, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return self.business_name


# ==========================================
# SHELF
# ==========================================

class Shelf(models.Model):
    shelf_code = models.CharField(max_length=20, unique=True)
    description = models.CharField(max_length=150, blank=True)

    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "Shelf"
        verbose_name_plural = "Shelves"

    def __str__(self):
        return self.shelf_code


# ==========================================
# SHELF ALLOCATION
# ==========================================

class ShelfAllocation(models.Model):
    shelf = models.ForeignKey(
        Shelf,
        on_delete=models.PROTECT,
        related_name="allocations"
    )

    vendor = models.ForeignKey(
        Vendor,
        on_delete=models.PROTECT,
        related_name="shelf_allocations"
    )

    allocation_start_date = models.DateField()
    rental_effective_date = models.DateField()

    allocation_end_date = models.DateField(
        null=True,
        blank=True
    )

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-allocation_start_date"]
        constraints = [
            models.UniqueConstraint(
                fields=["shelf"],
                condition=models.Q(allocation_end_date__isnull=True),
                name="unique_active_shelf_allocation"
            )
        ]

    def __str__(self):
        return f"{self.shelf.shelf_code} - {self.vendor.business_name}"


# ==========================================
# PRODUCT
# ==========================================

class Product(models.Model):
    vendor = models.ForeignKey(
        Vendor,
        on_delete=models.PROTECT,
        related_name="products"
    )

    shelf = models.ForeignKey(
        Shelf,
        on_delete=models.PROTECT,
        related_name="products",
        null=True,
        blank=True
    )

    name = models.CharField(max_length=150)
    sku = models.CharField(max_length=50, unique=True)
    description = models.TextField(blank=True)

    quantity = models.PositiveIntegerField(default=0)
    low_stock_threshold = models.PositiveIntegerField(default=5)

    selling_price = models.DecimalField(
        max_digits=10,
        decimal_places=2
    )

    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def clean(self):
        super().clean()

        if not self.shelf_id:
            raise ValidationError({
                "shelf": "Every product must be assigned to a shelf."
            })

        active_allocation = ShelfAllocation.objects.filter(
            shelf_id=self.shelf_id,
            vendor_id=self.vendor_id,
            allocation_end_date__isnull=True
        ).exists()

        if not active_allocation:
            raise ValidationError({
                "shelf": "This shelf is not currently allocated to this vendor."
            })

    def __str__(self):
        return f"{self.name} - {self.vendor.business_name}"


# ==========================================
# STOCK MOVEMENT
# ==========================================

class StockMovement(models.Model):

    class MovementType(models.TextChoices):
        RECEIVED = "RECEIVED", "Stock Received"
        DISPATCHED = "DISPATCHED", "Order Dispatched"
        PICKED_UP = "PICKED_UP", "Customer Pickup"
        COURIER = "COURIER", "Courier Dispatch"
        ADJUSTMENT = "ADJUSTMENT", "Stock Adjustment"

    product = models.ForeignKey(
        Product,
        on_delete=models.PROTECT,
        related_name="stock_movements"
    )

    movement_type = models.CharField(
        max_length=20,
        choices=MovementType.choices
    )

    quantity = models.PositiveIntegerField()

    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT
    )

    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return (
            f"{self.product.name} - "
            f"{self.movement_type} ({self.quantity})"
        )


# ==========================================
# STOCK INTAKE
# ==========================================

class StockIntake(models.Model):

    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending Verification"
        VERIFIED = "VERIFIED", "Verified"
        REJECTED = "REJECTED", "Rejected"

    vendor = models.ForeignKey(
        Vendor,
        on_delete=models.PROTECT,
        related_name="stock_intakes"
    )

    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="submitted_stock_intakes"
    )

    verified_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="verified_stock_intakes"
    )

    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PENDING
    )

    notes = models.TextField(blank=True)

    submitted_at = models.DateTimeField(auto_now_add=True)
    verified_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return f"Intake #{self.pk} - {self.vendor.business_name}"


# ==========================================
# STOCK INTAKE ITEMS
# ==========================================

class StockIntakeItem(models.Model):

    intake = models.ForeignKey(
        StockIntake,
        on_delete=models.CASCADE,
        related_name="items"
    )

    product = models.ForeignKey(
        Product,
        on_delete=models.PROTECT,
        related_name="intake_items"
    )

    quantity_submitted = models.PositiveIntegerField()

    quantity_verified = models.PositiveIntegerField(
        null=True,
        blank=True
    )

    def clean(self):
        super().clean()

        if self.intake_id and self.product_id:
            if self.intake.vendor_id != self.product.vendor_id:
                raise ValidationError(
                    "The product must belong to the vendor submitting the intake."
                )

        if self.quantity_submitted is not None and self.quantity_submitted <= 0:
            raise ValidationError({
                "quantity_submitted": "Submitted quantity must be greater than zero."
            })

        if self.quantity_verified is not None and self.quantity_verified < 0:
            raise ValidationError({
                "quantity_verified": "Verified quantity must be greater than zero."
            })

    def __str__(self):
        return f"{self.product.name} - Intake #{self.intake_id}"
