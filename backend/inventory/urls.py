
from rest_framework.routers import DefaultRouter

from .views import (
    VendorViewSet,
    ShelfViewSet,
    ShelfAllocationViewSet,
    ProductViewSet,
    StockMovementViewSet,
    StockIntakeViewSet,
    StockIntakeItemViewSet,
)

router = DefaultRouter()

router.register("vendors", VendorViewSet, basename="vendor")
router.register("shelves", ShelfViewSet, basename="shelf")
router.register("shelf-allocations", ShelfAllocationViewSet, basename="shelf-allocation")
router.register("products", ProductViewSet, basename="product")
router.register("stock-movements", StockMovementViewSet, basename="stock-movement")
router.register("stock-intakes", StockIntakeViewSet, basename="stock-intake")
router.register("stock-intake-items", StockIntakeItemViewSet, basename="stock-intake-item")

urlpatterns = router.urls
