
from django.db import transaction
from django.core.exceptions import ValidationError
from django.utils import timezone

from .models import (
    Product,
    StockMovement,
    StockIntake,
    StockIntakeItem,
)


# ==========================================
# STOCK MOVEMENT MANAGEMENT
# ==========================================

@transaction.atomic
def record_stock_movement(
    product_id,
    movement_type,
    quantity,
    recorded_by,
    notes=""
):
    """
    Record stock received, dispatched, picked up,
    sent to a courier, or adjusted.
    """

    if not isinstance(quantity, int) or isinstance(quantity, bool):
        raise ValidationError("Quantity must be a whole number.")

    if quantity <= 0:
        raise ValidationError("Quantity must be greater than zero.")

    product = Product.objects.select_for_update().get(
        id=product_id
    )

    if movement_type == StockMovement.MovementType.RECEIVED:

        product.quantity += quantity

    elif movement_type in [
        StockMovement.MovementType.DISPATCHED,
        StockMovement.MovementType.PICKED_UP,
        StockMovement.MovementType.COURIER,
    ]:

        if product.quantity < quantity:
            raise ValidationError(
                f"Insufficient stock. Available quantity: {product.quantity}"
            )

        product.quantity -= quantity

    elif movement_type == StockMovement.MovementType.ADJUSTMENT:

        raise ValidationError(
            "Use the stock adjustment service for adjustments."
        )

    else:

        raise ValidationError("Invalid stock movement type.")

    product.save(update_fields=["quantity"])

    movement = StockMovement.objects.create(
        product=product,
        movement_type=movement_type,
        quantity=quantity,
        recorded_by=recorded_by,
        notes=notes
    )

    return movement


# ==========================================
# STOCK INTAKE VERIFICATION
# ==========================================

@transaction.atomic
def verify_stock_intake(
    intake_id,
    verified_by,
    verified_quantities
):
    """
    Verify a vendor's submitted stock intake.

    verified_quantities must be a dictionary:

    {
        "stock_intake_item_id": actual_quantity_counted
    }

    Example:

    {
        "5": 10,
        "6": 8
    }

    Only physically verified quantities are added
    to product inventory.
    """

    # Validate the supplied data
    if not isinstance(verified_quantities, dict):
        raise ValidationError(
            "Verified quantities must be provided as a dictionary."
        )

    # Lock the intake to prevent simultaneous verification
    intake = StockIntake.objects.select_for_update().get(
        id=intake_id
    )

    # Prevent duplicate verification
    if intake.status != StockIntake.Status.PENDING:
        raise ValidationError(
            "Only pending stock intakes can be verified."
        )

    # Retrieve and lock all intake items
    items = list(
        intake.items.select_related("product").select_for_update()
    )

    if not items:
        raise ValidationError(
            "This stock intake has no items."
        )

    # Verify every item
    for item in items:

        # Accept either string or integer item IDs
        item_id = str(item.id)

        if item_id in verified_quantities:
            submitted_quantity = verified_quantities[item_id]

        elif item.id in verified_quantities:
            submitted_quantity = verified_quantities[item.id]

        else:
            raise ValidationError(
                f"Verified quantity missing for {item.product.name}."
            )

        # Validate quantity type and value
        if isinstance(submitted_quantity, bool):
            raise ValidationError(
                f"Invalid verified quantity for {item.product.name}."
            )

        try:
            quantity = int(submitted_quantity)

        except (TypeError, ValueError):
            raise ValidationError(
                f"Invalid verified quantity for {item.product.name}."
            )

        # Reject negative quantities
        if quantity < 0:
            raise ValidationError(
                f"Verified quantity cannot be negative for {item.product.name}."
            )

        # Store the physically counted quantity
        item.quantity_verified = quantity

        item.save(
            update_fields=["quantity_verified"]
        )

        # Add verified stock to inventory
        if quantity > 0:

            product = Product.objects.select_for_update().get(
                id=item.product_id
            )

            product.quantity += quantity

            product.save(
                update_fields=["quantity"]
            )

            # Record the stock movement
            StockMovement.objects.create(
                product=product,
                movement_type=StockMovement.MovementType.RECEIVED,
                quantity=quantity,
                recorded_by=verified_by,
                notes=f"Verified stock intake #{intake.id}"
            )

    # Mark intake as verified after all items succeed
    intake.status = StockIntake.Status.VERIFIED
    intake.verified_by = verified_by
    intake.verified_at = timezone.now()

    intake.save(
        update_fields=[
            "status",
            "verified_by",
            "verified_at"
        ]
    )

    return intake
