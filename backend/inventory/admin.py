
from django.contrib import admin

from .models import (
    Vendor,
    Shelf,
    ShelfAllocation,
    Product,
    StockMovement,
    StockIntake,
    StockIntakeItem
)


# ==========================================
# VENDOR ADMIN
# ==========================================

@admin.register(Vendor)
class VendorAdmin(admin.ModelAdmin):

    list_display = (
        "business_name",
        "business_phone",
        "business_email",
        "is_active",
        "created_at",
    )

    search_fields = (
        "business_name",
        "business_phone",
        "business_email",
    )

    list_filter = ("is_active",)


# ==========================================
# SHELF ADMIN
# ==========================================

@admin.register(Shelf)
class ShelfAdmin(admin.ModelAdmin):

    list_display = (
        "shelf_code",
        "description",
        "is_active",
        "created_at",
    )

    search_fields = ("shelf_code",)

    list_filter = ("is_active",)


# ==========================================
# SHELF ALLOCATION ADMIN
# ==========================================

@admin.register(ShelfAllocation)
class ShelfAllocationAdmin(admin.ModelAdmin):

    list_display = (
        "shelf",
        "vendor",
        "allocation_start_date",
        "rental_effective_date",
        "allocation_end_date",
    )

    search_fields = (
        "shelf__shelf_code",
        "vendor__business_name",
    )

    list_filter = (
        "allocation_start_date",
        "rental_effective_date",
    )


# ==========================================
# PRODUCT ADMIN
# ==========================================

@admin.register(Product)
class ProductAdmin(admin.ModelAdmin):

    list_display = (
        "name",
        "sku",
        "vendor",
        "shelf",
        "quantity",
        "low_stock_threshold",
        "selling_price",
        "is_active",
    )

    search_fields = (
        "name",
        "sku",
        "vendor__business_name",
    )

    list_filter = (
        "is_active",
        "vendor",
    )


# ==========================================
# STOCK MOVEMENT ADMIN
# ==========================================

@admin.register(StockMovement)
class StockMovementAdmin(admin.ModelAdmin):

    list_display = (
        "product",
        "movement_type",
        "quantity",
        "recorded_by",
        "created_at",
    )

    search_fields = (
        "product__name",
        "product__sku",
        "notes",
    )

    list_filter = (
        "movement_type",
        "created_at",
    )

    readonly_fields = ("created_at",)


# ==========================================
# STOCK INTAKE ITEMS INLINE
# ==========================================

class StockIntakeItemInline(admin.TabularInline):
    model = StockIntakeItem
    extra = 1


# ==========================================
# STOCK INTAKE ADMIN
# ==========================================

@admin.register(StockIntake)
class StockIntakeAdmin(admin.ModelAdmin):

    list_display = (
        "id",
        "vendor",
        "status",
        "submitted_by",
        "verified_by",
        "submitted_at",
        "verified_at",
    )

    search_fields = (
        "vendor__business_name",
        "submitted_by__username",
    )

    list_filter = (
        "status",
        "submitted_at",
    )

    inlines = [StockIntakeItemInline]

    readonly_fields = (
        "submitted_at",
        "verified_at",
    )
