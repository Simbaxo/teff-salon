
import type {
    CheckoutServiceAssignment,
    CheckoutAddonAssignment,
} from "./types";

import {
    calculateCheckoutCommissions,
} from "./technician-attribution";

type CheckoutTipRecipient = {
    employeeId: number;
};

// Prepare financial attribution from validated service assignments.
// Call only after assignment, price, and add-on validation succeeds.
export function prepareAttributedFinancials(
    services: CheckoutServiceAssignment[],
    addons: CheckoutAddonAssignment[],
    discountTotal: number,
    tips: CheckoutTipRecipient[],
    protectedCommissionBaseAmount: number = 0
) {
    const revenueItems = services.map((service) => ({
        employeeId: service.employeeId,
        price: service.price,
    }));

    // Add-ons belong to the technician assigned to their parent service.
    for (const addon of addons) {
        const parent = services[addon.serviceIndex];

        if (!parent) {
            throw new Error("CHECKOUT_ADDON_PARENT_INVALID");
        }

        revenueItems.push({
            employeeId: parent.employeeId,
            price: addon.price,
        });
    }

    const subtotal = revenueItems.reduce(
        (total, item) => total + item.price,
        0
    );

    if (!Number.isSafeInteger(subtotal)) {
        throw new Error("INVALID_ATTRIBUTED_SUBTOTAL");
    }

    // Preserve the original commission input validation.
    if (
        !Number.isSafeInteger(discountTotal) ||
        discountTotal < 0 ||
        revenueItems.some(
            (item) =>
                !Number.isSafeInteger(item.employeeId) ||
                item.employeeId <= 0 ||
                !Number.isSafeInteger(item.price) ||
                item.price < 0
        )
    ) {
        throw new Error("Invalid checkout commission input");
    }

    if (discountTotal > subtotal) {
        throw new Error("Invalid checkout discount");
    }

    // Validate server-calculated commission protection separately.
    if (
        !Number.isSafeInteger(protectedCommissionBaseAmount) ||
        protectedCommissionBaseAmount < 0 ||
        protectedCommissionBaseAmount > discountTotal ||
        (
            protectedCommissionBaseAmount !== 0 &&
            protectedCommissionBaseAmount !== discountTotal
        )
    ) {
        throw new Error("INVALID_CHECKOUT_COMMISSION_PROTECTION");
    }

    const commissionDiscount =
        discountTotal - protectedCommissionBaseAmount;

    const commissions = calculateCheckoutCommissions(
        revenueItems,
        commissionDiscount
    );

    // Tip recipients must have performed at least one selected service.
    const eligibleEmployeeIds = new Set(
        services.map((service) => service.employeeId)
    );

    const hasInvalidTipRecipient = tips.some(
        (tip) => !eligibleEmployeeIds.has(tip.employeeId)
    );

    if (hasInvalidTipRecipient) {
        throw new Error("INVALID_TIP_EMPLOYEE");
    }

    const commissionBaseTotal = commissions.reduce(
        (total, commission) => total + commission.commissionBase,
        0
    );

    // Reconcile actual customer revenue and any commission
    // base protected by a TEFF-funded loyalty discount.
    if (
        commissionBaseTotal !==
        subtotal - discountTotal + protectedCommissionBaseAmount
    ) {
        throw new Error("CHECKOUT_ATTRIBUTION_MISMATCH");
    }

    return {
        subtotal,
        commissions,
        eligibleEmployeeIds: [...eligibleEmployeeIds],
    };
}