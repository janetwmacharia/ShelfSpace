
from django.db import transaction
from django.core.exceptions import ValidationError
from django.contrib.auth import get_user_model
from django.utils import timezone
from decimal import Decimal, InvalidOperation

from inventory.models import Product, StockMovement

from .models import (
    Order,
    OrderItem,
    RiderAssignment,
    CustomerPickup,
    CourierDispatch,
    OrderPayment,
)


User = get_user_model()


@transaction.atomic
def submit_order(
    vendor,
    created_by,
    customer_name,
    customer_phone,
    fulfillment_method,
    items,
    delivery_address="",
    destination_city="",
    notes="",
    reported_amount_paid=Decimal("0.00"),
    reported_payment_method=None,
    reported_transaction_reference="",
    reported_payment_collected_by=None,
    balance_collection_by=Order.CollectionParty.VENDOR,
    expected_payment_method="",
):
    """Create an order, its items, and an optional vendor-reported payment.

    Stock is checked but NOT deducted at submission. Vendor-reported payments
    are always created as PENDING and must be confirmed by management.
    """
    if not items:
        raise ValidationError("An order must contain at least one item.")

    if fulfillment_method not in Order.FulfillmentMethod.values:
        raise ValidationError("Invalid fulfilment method.")

    if (
        fulfillment_method == Order.FulfillmentMethod.LOCAL_DELIVERY
        and not delivery_address
    ):
        raise ValidationError(
            "A delivery address is required for local delivery."
        )

    if (
        fulfillment_method == Order.FulfillmentMethod.COURIER
        and not destination_city
    ):
        raise ValidationError(
            "A destination city is required for courier dispatch."
        )

    product_ids = [item["product_id"] for item in items]

    if len(product_ids) != len(set(product_ids)):
        raise ValidationError(
            "A product can only appear once in an order."
        )

    products = Product.objects.filter(
        id__in=product_ids,
        vendor=vendor,
        is_active=True,
    )

    product_map = {
        product.id: product for product in products
    }

    if len(product_map) != len(product_ids):
        raise ValidationError(
            "One or more products do not belong to this vendor "
            "or are inactive."
        )

    try:
        reported_amount_paid = Decimal(str(reported_amount_paid))
    except (InvalidOperation, TypeError, ValueError):
        raise ValidationError(
            "Enter a valid reported payment amount."
        )

    if (
        not reported_amount_paid.is_finite()
        or reported_amount_paid < 0
    ):
        raise ValidationError(
            "Reported payment amount cannot be negative."
        )

    if reported_amount_paid > 0:
        if not reported_payment_method:
            raise ValidationError(
                "Select the reported payment method."
            )

        if not reported_payment_collected_by:
            raise ValidationError(
                "Specify who collected the reported payment."
            )

        if (
            reported_payment_method == Order.PaymentMethod.MPESA
            and not reported_transaction_reference.strip()
        ):
            raise ValidationError(
                "An M-Pesa transaction reference is required."
            )

    order = Order.objects.create(
        vendor=vendor,
        created_by=created_by,
        customer_name=customer_name,
        customer_phone=customer_phone,
        fulfillment_method=fulfillment_method,
        delivery_address=delivery_address,
        destination_city=destination_city,
        notes=notes,
        balance_collection_by=balance_collection_by,
        expected_payment_method=expected_payment_method,
    )

    order_total = Decimal("0.00")

    for item in items:
        quantity = item["quantity"]

        if quantity <= 0:
            raise ValidationError(
                "Order quantities must be greater than zero."
            )

        product = product_map[item["product_id"]]

        if product.quantity < quantity:
            raise ValidationError(
                f"Insufficient stock for {product.name}. "
                f"Available: {product.quantity}."
            )

        OrderItem.objects.create(
            order=order,
            product=product,
            quantity=quantity,
            unit_price=product.selling_price,
        )

        order_total += (
            Decimal(str(product.selling_price)) * quantity
        )

    if reported_amount_paid > order_total:
        raise ValidationError(
            "Reported payment cannot exceed the order total."
        )

    if reported_amount_paid > 0:
        OrderPayment.objects.create(
            order=order,
            amount=reported_amount_paid,
            payment_method=reported_payment_method,
            collected_by_party=reported_payment_collected_by,
            status=OrderPayment.Status.PENDING,
            transaction_reference=(
                reported_transaction_reference.strip()
            ),
            recorded_by=created_by,
            notes=(
                "Payment reported by vendor during order submission; "
                "awaiting management confirmation."
            ),
        )

    return order


@transaction.atomic
def process_local_delivery_order(order_id, processed_by):
    """Start management processing of a local delivery order."""

    order = Order.objects.select_for_update().get(id=order_id)

    if order.fulfillment_method != Order.FulfillmentMethod.LOCAL_DELIVERY:
        raise ValidationError(
            "This is not a local delivery order."
        )

    if order.status != Order.Status.SUBMITTED:
        raise ValidationError(
            "Only submitted orders can be processed."
        )

    if not order.items.exists():
        raise ValidationError(
            "This order has no items."
        )

    order.status = Order.Status.PROCESSING
    order.save(update_fields=["status", "updated_at"])

    return order


@transaction.atomic
def mark_local_delivery_ready(order_id, processed_by):
    """Confirm that a local delivery order is ready for rider assignment."""

    order = Order.objects.select_for_update().get(id=order_id)

    if order.fulfillment_method != Order.FulfillmentMethod.LOCAL_DELIVERY:
        raise ValidationError(
            "This is not a local delivery order."
        )

    if order.status != Order.Status.PROCESSING:
        raise ValidationError(
            "Only processing orders can be marked ready."
        )

    items = order.items.select_related("product")

    if not items.exists():
        raise ValidationError(
            "This order has no items."
        )

    for item in items:
        product = Product.objects.select_for_update().get(
            id=item.product_id
        )

        if product.quantity < item.quantity:
            raise ValidationError(
                f"Insufficient stock for {product.name}. "
                f"Available: {product.quantity}."
            )

    order.status = Order.Status.READY
    order.save(update_fields=["status", "updated_at"])

    return order


@transaction.atomic
def handover_order(order_id, processed_by):
    """
    Record the physical handover of an order for fulfilment.

    Local delivery: requires a rider assignment.
    Customer pickup: requires a pickup record.
    Courier: requires a courier dispatch record.

    Stock is deducted exactly once during handover.
    """

    order = Order.objects.select_for_update().get(
        id=order_id
    )

    if order.status != Order.Status.READY:
        raise ValidationError(
            "Only orders marked READY can be handed over."
        )

    if not order.items.exists():
        raise ValidationError(
            "This order has no items."
        )

    movement_types = {
        Order.FulfillmentMethod.LOCAL_DELIVERY:
            StockMovement.MovementType.DISPATCHED,

        Order.FulfillmentMethod.CUSTOMER_PICKUP:
            StockMovement.MovementType.PICKED_UP,

        Order.FulfillmentMethod.COURIER:
            StockMovement.MovementType.COURIER,
    }

    movement_type = movement_types[order.fulfillment_method]

    if order.fulfillment_method == Order.FulfillmentMethod.LOCAL_DELIVERY:

        assignment = RiderAssignment.objects.filter(
            order=order,
            status__in=[
                RiderAssignment.Status.ASSIGNED,
                RiderAssignment.Status.ACCEPTED,
            ]
        ).first()

        if not assignment:
            raise ValidationError(
                "Assign a rider before handing over this order."
            )

        assignment.status = RiderAssignment.Status.PICKED_UP
        assignment.save(update_fields=["picked_up_at", "status"])

        assignment.picked_up_at = timezone.now()
        assignment.save(update_fields=["picked_up_at"])

        order.status = Order.Status.OUT_FOR_DELIVERY

    elif order.fulfillment_method == Order.FulfillmentMethod.CUSTOMER_PICKUP:

        pickup = CustomerPickup.objects.select_for_update().filter(
            order=order,
            status=CustomerPickup.Status.AWAITING_COLLECTION
        ).first()

        if not pickup:
            raise ValidationError(
                "Create an awaiting-collection pickup record first."
            )

        pickup.status = CustomerPickup.Status.COLLECTED
        pickup.collected_by = processed_by
        pickup.collected_at = timezone.now()

        pickup.save(
            update_fields=[
                "status",
                "collected_by",
                "collected_at"
            ]
        )

        order.status = Order.Status.COMPLETED

    elif order.fulfillment_method == Order.FulfillmentMethod.COURIER:

        dispatch = CourierDispatch.objects.select_for_update().filter(
            order=order,
            status__in=[
                CourierDispatch.Status.AT_COURIER,
                CourierDispatch.Status.ASSIGNED_TO_RIDER,
            ]
        ).first()

        if not dispatch:
            raise ValidationError(
                "Create a courier dispatch record before handover."
            )

        if not dispatch.dispatch_receipt_reference:
            raise ValidationError(
                "Record the courier receipt before confirming dispatch."
            )

        dispatch.status = CourierDispatch.Status.DISPATCHED
        dispatch.dispatched_at = timezone.now()

        dispatch.save(
            update_fields=["status", "dispatched_at"]
        )

        order.status = Order.Status.DISPATCHED

    else:
        raise ValidationError(
            "Unsupported fulfilment method."
        )

    for item in order.items.select_related("product"):

        product = Product.objects.select_for_update().get(
            id=item.product_id
        )

        if product.quantity < item.quantity:
            raise ValidationError(
                f"Insufficient stock for {product.name}. "
                f"Available: {product.quantity}."
            )

        product.quantity -= item.quantity
        product.save(update_fields=["quantity"])

        StockMovement.objects.create(
            product=product,
            movement_type=movement_type,
            quantity=item.quantity,
            recorded_by=processed_by,
            notes=f"Order handover: {order.order_reference}"
        )

    order.save(update_fields=["status", "updated_at"])

    return order


@transaction.atomic
def receive_customer_pickup(order_id, received_by):
    """Register a customer pickup parcel received at ShelfSpace."""

    order = Order.objects.select_for_update().get(
        id=order_id
    )

    if order.fulfillment_method != Order.FulfillmentMethod.CUSTOMER_PICKUP:
        raise ValidationError(
            "This order is not a customer pickup order."
        )

    if order.status != Order.Status.SUBMITTED:
        raise ValidationError(
            "Only newly submitted orders can be received."
        )

    if not order.items.exists():
        raise ValidationError(
            "Cannot receive an order without items."
        )

    if CustomerPickup.objects.filter(order=order).exists():
        raise ValidationError(
            "A pickup record already exists for this order."
        )

    pickup = CustomerPickup.objects.create(
        order=order,
        received_by=received_by
    )

    order.status = Order.Status.READY
    order.save(update_fields=["status", "updated_at"])

    return pickup


@transaction.atomic
def collect_customer_pickup(pickup_id, collected_by):
    """Confirm that a customer has collected their parcel."""

    pickup = CustomerPickup.objects.select_for_update().select_related(
        "order"
    ).get(id=pickup_id)

    if pickup.status != CustomerPickup.Status.AWAITING_COLLECTION:
        raise ValidationError(
            "This parcel is not awaiting collection."
        )

    order = Order.objects.select_for_update().get(
        id=pickup.order_id
    )

    if order.status != Order.Status.READY:
        raise ValidationError(
            "This order is not ready for collection."
        )

    return handover_order(
        order_id=order.id,
        processed_by=collected_by
    )


@transaction.atomic
def register_courier_dispatch(
    order_id,
    courier_name,
    destination_city,
    courier_cost,
    recorded_by,
    notes=""
):
    """Register a vendor's parcel for upcountry courier dispatch."""

    order = Order.objects.select_for_update().get(
        id=order_id
    )

    if order.fulfillment_method != Order.FulfillmentMethod.COURIER:
        raise ValidationError(
            "This is not an upcountry courier order."
        )

    if order.status != Order.Status.SUBMITTED:
        raise ValidationError(
            "Only newly submitted orders can be registered."
        )

    if not order.items.exists():
        raise ValidationError(
            "Cannot register an order without items."
        )

    if CourierDispatch.objects.filter(order=order).exists():
        raise ValidationError(
            "A courier dispatch record already exists."
        )

    if not courier_name.strip():
        raise ValidationError("Courier name is required.")

    if not destination_city.strip():
        raise ValidationError("Destination city is required.")

    try:
        courier_cost = Decimal(str(courier_cost))
    except (InvalidOperation, TypeError, ValueError):
        raise ValidationError("Enter a valid courier cost.")

    if not courier_cost.is_finite():
        raise ValidationError("Enter a valid courier cost.")

    if courier_cost < 0:
        raise ValidationError("Courier cost cannot be negative.")

    dispatch = CourierDispatch.objects.create(
        order=order,
        courier_name=courier_name,
        destination_city=destination_city,
        courier_cost=courier_cost,
        recorded_by=recorded_by,
        notes=notes
    )

    order.status = Order.Status.PROCESSING
    order.save(update_fields=["status", "updated_at"])

    return dispatch


@transaction.atomic
def assign_courier_rider(dispatch_id, rider):
    """Assign a ShelfSpace rider to take a parcel to the courier office."""

    dispatch = CourierDispatch.objects.select_for_update().get(
        id=dispatch_id
    )

    if dispatch.status != CourierDispatch.Status.AWAITING_DISPATCH:
        raise ValidationError(
            "Only parcels awaiting dispatch can be assigned."
        )

    if rider.role != "RIDER":
        raise ValidationError(
            "Only users with the RIDER role can handle courier parcels."
        )

    dispatch.rider = rider
    dispatch.status = CourierDispatch.Status.ASSIGNED_TO_RIDER

    dispatch.save(update_fields=["rider", "status"])

    return dispatch


@transaction.atomic
def record_courier_receipt(
    dispatch_id,
    receipt_reference,
    recorded_by
):
    """Record proof that the parcel was handed over to the courier company."""

    dispatch = CourierDispatch.objects.select_for_update().select_related(
        "order"
    ).get(id=dispatch_id)

    if dispatch.status != CourierDispatch.Status.ASSIGNED_TO_RIDER:
        raise ValidationError(
            "The parcel must first be assigned to a rider."
        )

    if not dispatch.rider:
        raise ValidationError(
            "No rider has been assigned to this parcel."
        )

    if not receipt_reference or not receipt_reference.strip():
        raise ValidationError(
            "Courier receipt reference is required."
        )

    order = Order.objects.select_for_update().get(
        id=dispatch.order_id
    )

    if order.status != Order.Status.PROCESSING:
        raise ValidationError(
            "This order is not ready for courier receipt recording."
        )

    dispatch.dispatch_receipt_reference = receipt_reference.strip()
    dispatch.status = CourierDispatch.Status.AT_COURIER

    dispatch.save(
        update_fields=[
            "dispatch_receipt_reference",
            "status"
        ]
    )

    order.status = Order.Status.READY
    order.save(update_fields=["status", "updated_at"])

    return dispatch


@transaction.atomic
def confirm_courier_dispatch(dispatch_id, confirmed_by):
    """Confirm dispatch after the courier receipt has been recorded."""

    dispatch = CourierDispatch.objects.select_for_update().get(
        id=dispatch_id
    )

    if dispatch.status != CourierDispatch.Status.AT_COURIER:
        raise ValidationError(
            "The parcel must be recorded at the courier office first."
        )

    if not dispatch.dispatch_receipt_reference:
        raise ValidationError(
            "A courier receipt reference is required."
        )

    return handover_order(
        order_id=dispatch.order_id,
        processed_by=confirmed_by
    )


@transaction.atomic
def accept_rider_assignment(assignment_id, rider):

    assignment = (
        RiderAssignment.objects
        .select_for_update()
        .get(id=assignment_id)
    )

    if rider.role != "RIDER":
        raise ValidationError(
            "Only riders can accept assignments."
        )

    if assignment.rider_id != rider.id:
        raise ValidationError(
            "You can only accept assignments given to you."
        )

    if assignment.status != RiderAssignment.Status.ASSIGNED:
        raise ValidationError(
            "This assignment is no longer available for acceptance."
        )

    assignment.status = RiderAssignment.Status.ACCEPTED
    assignment.save(update_fields=["status"])

    return assignment


@transaction.atomic
def start_delivery(assignment_id, rider):

    assignment = (
        RiderAssignment.objects
        .select_for_update()
        .get(id=assignment_id)
    )

    if assignment.rider_id != rider.id:
        raise ValidationError(
            "You can only update your own deliveries."
        )

    if assignment.status != RiderAssignment.Status.PICKED_UP:
        raise ValidationError(
            "The order must be picked up before delivery starts."
        )

    assignment.status = RiderAssignment.Status.IN_TRANSIT
    assignment.save(update_fields=["status"])

    return assignment


@transaction.atomic
def complete_delivery(assignment_id, rider, delivery_notes=""):

    assignment = (
        RiderAssignment.objects
        .select_for_update()
        .select_related("order")
        .get(id=assignment_id)
    )

    if assignment.rider_id != rider.id:
        raise ValidationError(
            "You can only complete your own deliveries."
        )

    if assignment.status != RiderAssignment.Status.IN_TRANSIT:
        raise ValidationError(
            "Only deliveries in transit can be completed."
        )

    order = Order.objects.select_for_update().get(
        id=assignment.order_id
    )

    if order.status != Order.Status.OUT_FOR_DELIVERY:
        raise ValidationError(
            "This order is not currently out for delivery."
        )

    assignment.status = RiderAssignment.Status.DELIVERED
    assignment.delivered_at = timezone.now()
    assignment.delivery_notes = delivery_notes

    assignment.save(
        update_fields=[
            "status",
            "delivered_at",
            "delivery_notes",
        ]
    )

    order.status = Order.Status.COMPLETED
    order.save(update_fields=["status", "updated_at"])

    return assignment

# ==========================================
# ORDER PAYMENT SERVICES
# ==========================================

def get_order_total(order):
    """Return the total value of an order's items."""

    return sum(
        (
            Decimal(str(item.subtotal))
            for item in order.items.all()
        ),
        Decimal("0.00"),
    )


def get_confirmed_payment_total(order):
    """Return the sum of confirmed payments for an order."""

    return sum(
        order.payments.filter(
            status=OrderPayment.Status.CONFIRMED
        ).values_list("amount", flat=True),
        Decimal("0.00"),
    )


@transaction.atomic
def record_order_payment(
    order_id,
    amount,
    payment_method,
    collected_by_party,
    recorded_by,
    transaction_reference="",
    notes="",
    payment_source=OrderPayment.PaymentSource.MANUAL,
):
    """Record a payment. New records remain pending until confirmed."""

    order = Order.objects.select_for_update().get(id=order_id)

    try:
        amount = Decimal(str(amount))
    except (InvalidOperation, TypeError, ValueError):
        raise ValidationError("Enter a valid payment amount.")

    if not amount.is_finite() or amount <= 0:
        raise ValidationError(
            "Payment amount must be greater than zero."
        )

    if payment_method not in Order.PaymentMethod.values:
        raise ValidationError("Invalid payment method.")

    if collected_by_party not in Order.CollectionParty.values:
        raise ValidationError("Invalid payment collection party.")

    if payment_source not in OrderPayment.PaymentSource.values:
        raise ValidationError("Invalid payment source.")

    if (
        payment_method == Order.PaymentMethod.MPESA
        and payment_source == OrderPayment.PaymentSource.MANUAL
        and not transaction_reference.strip()
    ):
        raise ValidationError(
            "An M-Pesa transaction reference is required."
        )

    already_recorded = sum(
        order.payments.filter(
            status__in=[
                OrderPayment.Status.PENDING,
                OrderPayment.Status.CONFIRMED,
            ]
        ).values_list("amount", flat=True),
        Decimal("0.00"),
    )

    if already_recorded + amount > get_order_total(order):
        raise ValidationError(
            "This payment would make recorded payments exceed "
            "the order total."
        )

    return OrderPayment.objects.create(
        order=order,
        amount=amount,
        payment_method=payment_method,
        payment_source=payment_source,
        collected_by_party=collected_by_party,
        status=OrderPayment.Status.PENDING,
        transaction_reference=transaction_reference.strip(),
        recorded_by=recorded_by,
        notes=notes,
    )


@transaction.atomic
def confirm_order_payment(
    payment_id,
    confirmed_by,
    verified_by_daraja=False,
):
    """Confirm a pending payment.

    Daraja payments require the verified Safaricom processing path.
    """

    payment = OrderPayment.objects.select_for_update().select_related(
        "order"
    ).get(id=payment_id)

    if payment.status != OrderPayment.Status.PENDING:
        raise ValidationError(
            "Only pending payments can be confirmed."
        )

    if (
        payment.payment_source == OrderPayment.PaymentSource.DARAJA
        and not verified_by_daraja
    ):
        raise ValidationError(
            "Daraja payments must be confirmed through "
            "Safaricom transaction verification."
        )

    confirmed_total = get_confirmed_payment_total(payment.order)

    if confirmed_total + payment.amount > get_order_total(payment.order):
        raise ValidationError(
            "Confirming this payment would exceed the order total."
        )

    payment.status = OrderPayment.Status.CONFIRMED
    payment.confirmed_by = confirmed_by
    payment.confirmed_at = timezone.now()

    payment.save(
        update_fields=[
            "status",
            "confirmed_by",
            "confirmed_at",
        ]
    )

    return payment


@transaction.atomic
def reject_order_payment(
    payment_id,
    rejected_by,
    reason="",
    verified_by_daraja=False,
):
    """Reject a pending payment report.

    Daraja payments require the verified Safaricom processing path.
    """

    payment = OrderPayment.objects.select_for_update().get(
        id=payment_id
    )

    if payment.status != OrderPayment.Status.PENDING:
        raise ValidationError(
            "Only pending payments can be rejected."
        )

    if (
        payment.payment_source == OrderPayment.PaymentSource.DARAJA
        and not verified_by_daraja
    ):
        raise ValidationError(
            "Daraja payments must be processed through "
            "Safaricom transaction verification."
        )

    payment.status = OrderPayment.Status.REJECTED
    payment.confirmed_by = rejected_by
    payment.confirmed_at = timezone.now()

    if reason:
        payment.notes = (
            f"{payment.notes} Rejection reason: {reason}"
        ).strip()

    payment.save(
        update_fields=[
            "status",
            "confirmed_by",
            "confirmed_at",
            "notes",
        ]
    )

    return payment
