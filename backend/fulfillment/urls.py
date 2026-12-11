
from django.urls import path

from .views import (
    OrderListCreateAPIView,
    OrderDetailAPIView,
    OrderManagementActionAPIView,
    ManagementDashboardAPIView,
    RiderAssignmentListCreateAPIView,
    RiderAssignmentActionAPIView,
    CustomerPickupListCreateAPIView,
    CustomerPickupCollectAPIView,
    CourierDispatchListCreateAPIView,
    CourierDispatchActionAPIView,
    RiderListAPIView,
    OrderPaymentListCreateAPIView,
    OrderPaymentActionAPIView,
)


urlpatterns = [
    # Management dashboard
    path(
        "dashboard/",
        ManagementDashboardAPIView.as_view(),
        name="management-dashboard",
    ),

    # Orders
    path(
        "orders/",
        OrderListCreateAPIView.as_view(),
        name="order-list-create",
    ),
    path(
        "orders/<int:order_id>/",
        OrderDetailAPIView.as_view(),
        name="order-detail",
    ),
    path(
        "orders/<int:order_id>/<str:action>/",
        OrderManagementActionAPIView.as_view(),
        name="order-management-action",
    ),

    # Order payments
    path(
        "payments/",
        OrderPaymentListCreateAPIView.as_view(),
        name="payment-list-create",
    ),
    path(
        "payments/<int:payment_id>/<str:action>/",
        OrderPaymentActionAPIView.as_view(),
        name="payment-action",
    ),

    # Rider assignments
    path(
        "rider-assignments/",
        RiderAssignmentListCreateAPIView.as_view(),
        name="rider-assignment-list-create",
    ),
    path(
        "rider-assignments/<int:assignment_id>/<str:action>/",
        RiderAssignmentActionAPIView.as_view(),
        name="rider-assignment-action",
    ),
    path(
        "riders/",
        RiderListAPIView.as_view(),
        name="rider-list",
    ),

    # Customer pickups
    path(
        "pickups/",
        CustomerPickupListCreateAPIView.as_view(),
        name="pickup-list-create",
    ),
    path(
        "pickups/<int:pickup_id>/collect/",
        CustomerPickupCollectAPIView.as_view(),
        name="pickup-collect",
    ),

    # Courier dispatches
    path(
        "courier-dispatches/",
        CourierDispatchListCreateAPIView.as_view(),
        name="courier-dispatch-list-create",
    ),
    path(
        "courier-dispatches/<int:dispatch_id>/<str:action>/",
        CourierDispatchActionAPIView.as_view(),
        name="courier-dispatch-action",
    ),
]
