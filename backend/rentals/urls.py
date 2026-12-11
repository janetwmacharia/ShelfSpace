from django.urls import path

from .views import (
    RentalInvoiceListAPIView,
    GenerateRentalInvoicesAPIView,
    RentalPaymentListCreateAPIView,
    RentalPaymentVerificationAPIView,
)

urlpatterns = [
    path(
        "invoices/",
        RentalInvoiceListAPIView.as_view(),
        name="rental-invoices",
    ),
    path(
        "invoices/generate/",
        GenerateRentalInvoicesAPIView.as_view(),
        name="generate-rental-invoices",
    ),
    path(
        "payments/",
        RentalPaymentListCreateAPIView.as_view(),
        name="rental-payments",
    ),
    path(
        "payments/<int:payment_id>/<str:action>/",
        RentalPaymentVerificationAPIView.as_view(),
        name="verify-rental-payment",
    ),
]