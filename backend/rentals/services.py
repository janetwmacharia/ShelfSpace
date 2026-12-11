import calendar
from decimal import Decimal

from django.db import models, transaction

from inventory.models import ShelfAllocation
from .models import RentalInvoice


RENT_PER_SHELF = Decimal("2000.00")


def calculate_due_date(vendor, period_start):
    """
    Use the vendor's original shelf allocation day
    as the monthly rental due date.
    """

    first_allocation = (
        ShelfAllocation.objects
        .filter(vendor=vendor)
        .order_by("allocation_start_date")
        .first()
    )

    if not first_allocation:
        raise ValueError("Vendor has no shelf allocation history.")

    due_day = first_allocation.allocation_start_date.day

    last_day = calendar.monthrange(
        period_start.year,
        period_start.month
    )[1]

    return period_start.replace(day=min(due_day, last_day))


@transaction.atomic
def generate_monthly_rental_invoices(period_start, period_end):
    """
    Generate monthly rental invoices using shelf allocations
    effective at the beginning of the billing period.

    Shelf changes take effect from the following billing month.
    No partial-month charges are applied.
    """

    if period_start > period_end:
        raise ValueError("Period start cannot be after period end.")

    if (
        period_start.year != period_end.year
        or period_start.month != period_end.month
    ):
        raise ValueError("An invoice must cover one calendar month.")

    allocations = (
        ShelfAllocation.objects
        .select_related("vendor", "shelf")
        .filter(
            rental_effective_date__lte=period_start
        )
        .filter(
            models.Q(allocation_end_date__isnull=True)
            | models.Q(allocation_end_date__gte=period_start)
        )
    )

    vendor_ids = (
        allocations.values_list("vendor_id", flat=True)
        .distinct()
    )

    results = []

    for vendor_id in vendor_ids:
        vendor_allocations = allocations.filter(
            vendor_id=vendor_id
        )

        shelf_count = vendor_allocations.count()

        if shelf_count == 0:
            continue

        vendor = vendor_allocations.first().vendor

        total_amount = RENT_PER_SHELF * shelf_count

        due_date = calculate_due_date(
            vendor,
            period_start
        )

        invoice, created = RentalInvoice.objects.get_or_create(
            vendor=vendor,
            period_start=period_start,
            period_end=period_end,
            defaults={
                "shelf_count": shelf_count,
                "rate_per_shelf": RENT_PER_SHELF,
                "total_amount": total_amount,
                "due_date": due_date,
            },
        )

        results.append({
            "invoice": invoice,
            "created": created,
        })

    return results