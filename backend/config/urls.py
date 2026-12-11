
from django.contrib import admin
from django.urls import path, include

from .views import csrf_token, logout_view


urlpatterns = [
    path('admin/', admin.site.urls),

    # Inventory API
    path('api/inventory/', include('inventory.urls')),

    # Django REST Framework authentication
    path('api-auth/', include('rest_framework.urls')),

    # Fulfilment API
    path('api/fulfillment/', include('fulfillment.urls')),

    # CSRF protection
    path('api/csrf/', csrf_token, name='csrf-token'),

    # Rental management API
    path('api/rentals/', include('rentals.urls')),

    # Finance API
    path('api/finance/', include('finance.urls')),

    # Authentication API
    path('api/auth/logout/', logout_view, name='logout'),
    path('api/auth/', include('accounts.urls')),
]
