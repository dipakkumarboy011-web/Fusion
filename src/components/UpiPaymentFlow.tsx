import React, { useState } from 'react';
import {
  Check,
  Copy,
  MessageSquare,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import type { OrderRecord } from '../types/fusion.ts';
import {
  OFFICIAL_UPI_DETAILS,
  OFFICIAL_UPI_QR_IMAGE,
} from '../utils/deliveryRules.ts';
import {
  buildWhatsAppClickToChatUrl,
  generateWhatsAppOrderMessage,
} from '../utils/ordering.ts';

export interface UpiOrderItemSummary {
  name: string;
  quantity: number;
  unitPrice: number;
  customizationSummary?: string;
}

interface UpiPaymentFlowProps {
  amount: number;
  subtotal?: number;
  deliveryFee?: number;
  tax?: number;
  discount?: number;
  items?: UpiOrderItemSummary[];
  specialInstructions?: string;
  upiId?: string;
  whatsappNumber: string;
  customerName: string;
  customerPhone?: string;
  deliveryAddress?: string;
  lat?: number | null;
  lng?: number | null;
  distanceKm?: number | null;
  canProceedToOrder: boolean;
  disabledReason?: string | null;
  isSubmittingOrder: boolean;
  isRestaurantOpen?: boolean;
  closedNotice?: string;
  createdOrder: OrderRecord | null;
  onCreateUpiOrder: () => Promise<OrderRecord | null>;
  onValidationBlocked?: () => void;
  /**
   * 'qr-only' displays the clean Scan QR Code + Total Payable block (used in Step 2 of Checkout).
   * 'confirm-only' displays the "Have you completed the payment?" -> WhatsApp block (used in Step 3 of Checkout).
   * 'full' displays both QR + confirmation seamlessly (used in DirectOrderModal Step 3).
   */
  mode?: 'full' | 'qr-only' | 'confirm-only';
  onViewQr?: () => void;
}

export const UpiPaymentFlow: React.FC<UpiPaymentFlowProps> = ({
  amount,
  subtotal,
  deliveryFee = 0,
  tax = 0,
  discount = 0,
  items = [],
  specialInstructions = '',
  upiId,
  whatsappNumber,
  customerName,
  customerPhone = '',
  deliveryAddress = '',
  lat,
  lng,
  distanceKm,
  canProceedToOrder,
  disabledReason,
  isSubmittingOrder,
  isRestaurantOpen = true,
  closedNotice,
  createdOrder,
  onCreateUpiOrder,
  onValidationBlocked,
  mode = 'full',
  onViewQr,
}) => {
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [copiedWa, setCopiedWa] = useState(false);
  const [notYetHint, setNotYetHint] = useState(false);
  const [stepError, setStepError] = useState<string | null>(null);
  const [localOrder, setLocalOrder] = useState<OrderRecord | null>(createdOrder);

  const activeOrder = createdOrder || localOrder;
  const displayUpiId = upiId?.trim() || OFFICIAL_UPI_DETAILS.upiId;
  const safeTotal = Math.round(activeOrder?.total ?? amount);

  const handleCopyUpi = async () => {
    try {
      await navigator.clipboard.writeText(displayUpiId);
      setCopiedUpi(true);
      window.setTimeout(() => setCopiedUpi(false), 2000);
    } catch {
      // ignore clipboard restriction
    }
  };

  const handleConfirmPaid = async () => {
    setStepError(null);
    setNotYetHint(false);
    if (!isRestaurantOpen) {
      setStepError(
        closedNotice ||
          'Online ordering is currently unavailable. Please order between 10:00 AM and 10:00 PM IST.'
      );
      return;
    }
    if (!canProceedToOrder) {
      if (onValidationBlocked) {
        onValidationBlocked();
        return;
      }
      setStepError(
        disabledReason ||
          'Please verify your delivery details and minimum order amount before placing your order.'
      );
      return;
    }

    if (activeOrder) {
      return;
    }

    const order = await onCreateUpiOrder();
    if (order) {
      setLocalOrder(order);
    }
  };

  // Generate Online Payment WhatsApp message with PENDING VERIFICATION & screenshot verification prompt
  const waMessage = activeOrder?.whatsappMessage
    ? activeOrder.whatsappMessage
    : generateWhatsAppOrderMessage({
        orderId: activeOrder?.id,
        customerName: activeOrder?.customerName || customerName || 'Valued Customer',
        customerPhone: activeOrder?.customerPhone || customerPhone,
        items:
          activeOrder?.items && activeOrder.items.length > 0
            ? activeOrder.items.map((i) => ({
                name: i.dishName,
                quantity: i.quantity,
                unitPrice: i.unitPrice,
                customizationSummary: i.customizationSummary,
              }))
            : items,
        address: {
          label: activeOrder?.address?.label || 'Home',
          houseDetails: activeOrder?.address?.houseDetails || '',
          streetLocality:
            activeOrder?.address?.streetLocality ||
            deliveryAddress ||
            'Address pending',
          landmark: activeOrder?.address?.landmark || '',
          city: activeOrder?.address?.city || '',
          pinCode: activeOrder?.address?.pinCode || '',
          formattedAddress:
            activeOrder?.address?.formattedAddress ||
            deliveryAddress ||
            'Address pending',
          lat: activeOrder?.address?.lat ?? lat ?? undefined,
          lng: activeOrder?.address?.lng ?? lng ?? undefined,
        },
        deliveryDistanceKm: activeOrder?.deliveryDistanceKm ?? distanceKm,
        specialInstructions:
          activeOrder?.specialInstructions ?? specialInstructions,
        subtotal: activeOrder?.subtotal ?? subtotal ?? amount,
        deliveryFee: activeOrder?.deliveryFee ?? deliveryFee,
        tax: activeOrder?.tax ?? tax,
        discount: activeOrder?.discount ?? discount,
        total: safeTotal,
        paymentMethod: 'Online Payment (UPI)',
        orderDate: activeOrder?.createdAt,
      });

  const waUrl =
    activeOrder?.whatsappUrl ||
    buildWhatsAppClickToChatUrl(whatsappNumber, waMessage);

  return (
    <div
      data-testid="upi-payment-flow"
      className="rounded-2xl bg-white border border-[#E6DCD3] p-4 sm:p-5 space-y-5 text-[#18110D]"
    >
      {stepError && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 font-semibold">
          {stepError}
        </div>
      )}

      {/* CLEAN SCAN QR CODE SECTION (Original untouched Fusion QR + Total Payable beside it) */}
      {(mode === 'qr-only' || (mode === 'full' && !activeOrder)) && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row items-center sm:items-stretch gap-5">
            {/* Scannable Original QR Code on crisp white canvas */}
            <div className="w-full max-w-[230px] sm:w-[220px] shrink-0 rounded-2xl bg-white border border-[#E6DCD3] p-2.5 flex items-center justify-center shadow-sm">
              <img
                src={OFFICIAL_UPI_QR_IMAGE}
                alt="Fusion Restaurant UPI QR Code"
                data-testid="official-upi-qr-image"
                className="w-full h-auto block object-contain"
              />
            </div>

            {/* Scan QR Heading & Total Payable beside QR */}
            <div className="flex-1 flex flex-col justify-center text-center sm:text-left space-y-3">
              <div>
                <h3 className="text-sm font-extrabold tracking-wide text-[#18110D]">
                  SCAN QR CODE
                </h3>
                <p className="text-xs text-[#6E5A4C] mt-1">
                  Scan with any UPI app to pay for your order.
                </p>
              </div>

              <div className="rounded-xl bg-[#FAF6F2] border border-[#E6DCD3] px-4 py-3">
                <span className="block text-xs font-medium text-[#6E5A4C]">
                  Total Payable
                </span>
                <strong
                  data-testid="upi-total-payable"
                  className="text-2xl font-extrabold text-[#18110D] tabular-nums"
                >
                  ₹{safeTotal}
                </strong>
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-xs">
                  <span className="font-mono text-[#18110D] bg-[#FAF6F2] border border-[#E6DCD3] px-2.5 py-1 rounded-lg">
                    {displayUpiId}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyUpi()}
                    className="px-2.5 py-1 rounded-lg bg-white hover:bg-[#FAF6F2] border border-[#DFD3C8] text-xs font-semibold text-[#18110D] inline-flex items-center gap-1 transition-colors"
                  >
                    {copiedUpi ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-700">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[#F26522]" />
                        <span>Copy UPI ID</span>
                      </>
                    )}
                  </button>
                </div>
                <p className="text-[11px] text-[#7D6859]">
                  Google Pay · PhonePe · Paytm · BHIM UPI
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PAYMENT CONFIRMATION & WHATSAPP SCREENSHOT FLOW */}
      {(mode === 'confirm-only' || mode === 'full') && (
        <>
          {!activeOrder ? (
            <div className="space-y-3.5 pt-1">
              <div className="text-center sm:text-left space-y-1">
                <h4 className="text-base font-bold text-[#18110D]">
                  Have you completed the payment?
                </h4>
                <p className="text-xs text-[#6E5A4C]">
                  Payment status remains Pending Verification until the restaurant checks your screenshot on WhatsApp.
                </p>
              </div>

              {notYetHint && (
                <div className="p-3 rounded-xl bg-[#FFF5ED] border border-[#F5D6BE] text-xs text-[#8C3B14] flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Please scan the QR code and complete the ₹{safeTotal} UPI payment first, then select "Yes, I Have Paid".
                  </span>
                  {onViewQr && (
                    <button
                      type="button"
                      onClick={onViewQr}
                      className="text-xs font-bold text-[#F26522] hover:underline shrink-0"
                    >
                      View QR Code
                    </button>
                  )}
                </div>
              )}

              {!isRestaurantOpen && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-semibold">
                  {closedNotice ||
                    'Online ordering is currently closed. Ordering hours are 10:00 AM to 10:00 PM IST.'}
                </div>
              )}

              {isRestaurantOpen && !canProceedToOrder && disabledReason && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-semibold">
                  {disabledReason}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  data-testid="upi-payment-completed-yes"
                  disabled={!isRestaurantOpen || isSubmittingOrder}
                  onClick={() => void handleConfirmPaid()}
                  className="py-3 px-4 rounded-xl bg-[#F26522] hover:bg-[#E04F16] disabled:bg-[#E6DCD3] disabled:text-[#8A7566] disabled:cursor-not-allowed text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-sm"
                >
                  {isSubmittingOrder ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Placing Order...</span>
                    </>
                  ) : !isRestaurantOpen ? (
                    <span>Ordering Closed</span>
                  ) : (
                    <span>Yes, I Have Paid</span>
                  )}
                </button>

                <button
                  type="button"
                  data-testid="upi-payment-completed-no"
                  disabled={isSubmittingOrder || !isRestaurantOpen}
                  onClick={() => setNotYetHint(true)}
                  className="py-3 px-4 rounded-xl bg-white hover:bg-[#FAF6F2] disabled:opacity-50 border border-[#DFD3C8] text-[#18110D] text-sm font-semibold transition-colors"
                >
                  Not Yet
                </button>
              </div>
            </div>
          ) : (
            /* ORDER RECORDED -> CONTINUE TO WHATSAPP & SHARE SCREENSHOT */
            <div className="space-y-4">
              <div className="rounded-xl bg-[#FAF6F2] border border-[#E6DCD3] p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[#18110D]">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                    <span className="text-sm font-bold">
                      Order #{activeOrder.id} Placed
                    </span>
                  </div>
                  <span className="text-xs font-bold text-[#C84A12]">
                    Pending Verification
                  </span>
                </div>

                <p className="text-sm text-[#18110D] font-medium leading-relaxed">
                  Please attach your payment screenshot in the WhatsApp conversation so our team can verify the transaction.
                </p>

                <div className="pt-2 border-t border-[#E6DCD3] flex flex-wrap items-center justify-between gap-2 text-xs text-[#6E5A4C]">
                  <span>PAYMENT STATUS: PENDING VERIFICATION</span>
                  <span className="font-bold text-[#18110D] tabular-nums">
                    Total Payable: ₹{safeTotal}
                  </span>
                </div>
              </div>

              {isRestaurantOpen ? (
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="upi-continue-whatsapp-btn"
                  className="w-full py-3.5 px-5 rounded-full bg-[#F26522] hover:bg-[#E04F16] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md transition-colors"
                >
                  <MessageSquare className="w-4 h-4 shrink-0" />
                  <span>Continue to WhatsApp</span>
                </a>
              ) : (
                <button
                  type="button"
                  disabled
                  data-testid="upi-continue-whatsapp-btn"
                  className="w-full py-3.5 px-5 rounded-full bg-[#E6DCD3] text-[#8A7566] font-bold text-sm flex items-center justify-center gap-2 cursor-not-allowed"
                >
                  <MessageSquare className="w-4 h-4 shrink-0" />
                  <span>Ordering Closed (Opens 10:00 AM IST)</span>
                </button>
              )}

              <div className="flex items-center justify-between gap-2 text-xs text-[#7D6859]">
                <span>Attach your payment screenshot inside WhatsApp chat.</span>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(waMessage);
                      setCopiedWa(true);
                      window.setTimeout(() => setCopiedWa(false), 2000);
                    } catch {
                      // ignore
                    }
                  }}
                  className="text-[#F26522] hover:underline font-semibold shrink-0"
                >
                  {copiedWa ? 'Copied' : 'Copy Order Message'}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
