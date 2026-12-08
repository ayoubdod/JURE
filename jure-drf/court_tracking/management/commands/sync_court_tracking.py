from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = (
        "Reserved for a future authorized Mahakim connector. "
        "The manual connector does not contact the portal."
    )

    def handle(self, *args, **options):
        self.stdout.write(
            "Mahakim automatic retrieval is not available. "
            "No tracking connection was contacted and no snapshot was written. "
            "A missing run is not evidence that the court file is unchanged. "
            "Record a manual verification from the case workspace."
        )
