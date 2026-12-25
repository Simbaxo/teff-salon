
type BookingPushEnvironment = {
    NODE_ENV?: string;
    DATABASE_URL?: string;
    TEFF_BOOKING_TEST_DISABLE_PUSH?: string;
};

const approvedDevelopmentEndpoint =
    "ep-ancient-cherry-ax0y0y4q.c-4.us-east-2.aws.neon.tech";

export function shouldSuppressBookingPush(
    environment: BookingPushEnvironment
): boolean {
    if (
        environment.TEFF_BOOKING_TEST_DISABLE_PUSH !== "true"
    ) {
        return false;
    }

    if (environment.NODE_ENV !== "development") {
        throw new Error(
            "Unsafe booking notification test environment"
        );
    }

    if (!environment.DATABASE_URL) {
        throw new Error(
            "Missing booking test database configuration"
        );
    }

    let url: URL;

    try {
        url = new URL(environment.DATABASE_URL);
    } catch {
        throw new Error(
            "Invalid booking test database configuration"
        );
    }

    const endpoint = url.hostname.replace(/-pooler(?=\.)/, "");
    const approvedLocalCatalog =
        url.hostname === "127.0.0.1" &&
        url.pathname === "/teff_catalog_2027_test" &&
        ["postgres:", "postgresql:"].includes(url.protocol);
    if (endpoint !== approvedDevelopmentEndpoint && !approvedLocalCatalog) {
        throw new Error(
            "Booking notification suppression requires Neon Development or the dedicated local catalog test database"
        );
    }

    return true;
}
