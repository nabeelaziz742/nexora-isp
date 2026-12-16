import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models
from django.db.models import F


def backfill_collected_by(apps, schema_editor):
    Payment = apps.get_model("billing", "Payment")
    Payment.objects.filter(collected_by__isnull=True, received_by__isnull=False).update(
        collected_by=F("received_by")
    )


class Migration(migrations.Migration):

    dependencies = [
        ("billing", "0007_payment_proof_file"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name="payment",
            name="collected_by",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="billing_payments_collected",
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.RunPython(backfill_collected_by, migrations.RunPython.noop),
    ]
