"""
Custom template filters, loaded in templates with ``{% load store_extras %}``.

    {{ product.price|money }}        ->  $24.00
    {{ site.about_text|paragraphs }} ->  <p>...</p><p>...</p>
"""

from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from django import template
from django.conf import settings
from django.utils.html import format_html_join

register = template.Library()

# Symbol to put before the amount. Currencies not listed fall back to the ISO
# code after the amount, e.g. "24.00 CHF", which is always unambiguous.
CURRENCY_SYMBOLS = {
    "USD": "$",
    "CAD": "CA$",
    "AUD": "A$",
    "EUR": "€",
    "GBP": "£",
    "INR": "₹",
    "JPY": "¥",
}

# Currencies that have no minor unit (no "cents"). Stripe calls these
# "zero-decimal currencies"; this list matters again in Phase 3.
ZERO_DECIMAL_CURRENCIES = {"JPY", "KRW", "VND", "CLP", "ISK", "UGX", "XAF", "XOF"}


@register.filter
def money(value, currency: str | None = None) -> str:
    """
    Format a number as a price in the store currency.

    - Rounds half-up to 2 decimals (0 for zero-decimal currencies)
    - Adds thousands separators: 1234.5 -> "$1,234.50"
    - Returns "" for empty values so templates can use it unconditionally
    """
    if value in (None, ""):
        return ""
    try:
        amount = Decimal(str(value))
    except InvalidOperation:
        return str(value)

    code = (currency or settings.STORE_CURRENCY).upper()
    places = Decimal("1") if code in ZERO_DECIMAL_CURRENCIES else Decimal("0.01")
    amount = amount.quantize(places, rounding=ROUND_HALF_UP)
    number = f"{amount:,}"  # Decimal supports the "," thousands separator

    symbol = CURRENCY_SYMBOLS.get(code)
    return f"{symbol}{number}" if symbol else f"{number} {code}"


@register.filter
def paragraphs(text: str):
    """
    Turn plain text typed in the admin into HTML paragraphs.

    Blank lines separate paragraphs. Every paragraph is HTML-escaped by
    format_html_join, so text typed in the admin can never inject markup or
    scripts into the page.
    """
    if not text:
        return ""
    blocks = [block.strip() for block in str(text).replace("\r\n", "\n").split("\n\n")]
    return format_html_join("", "<p>{}</p>", ((block,) for block in blocks if block))
