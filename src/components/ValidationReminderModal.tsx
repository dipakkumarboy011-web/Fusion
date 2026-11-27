import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  X,
  MapPin,
  User,
  CreditCard,
  Clock,
  AlertCircle,
} from 'lucide-react';

export type ValidationReminderKind =
  | 'location'
  | 'name'
  | 'address'
  | 'payment'
  | 'closed'
  | 'warning';

export interface ValidationReminderState {
  kind: ValidationReminderKind;
  title: string;
  message: string;
  actionLabel: string;
  onAction?: () => void;
}

interface ValidationReminderModalProps {
  reminder: ValidationReminderState | null;
  onClose: () => void;
}

export const ValidationReminderModal: React.FC<ValidationReminderModalProps> = ({
  reminder,
  onClose,
}) => {
  useEffect(() => {
    if (!reminder) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [reminder, onClose]);

  const renderIcon = (kind: ValidationReminderKind) => {
    switch (kind) {
      case 'location':
      case 'address':
        return <MapPin className="w-5 h-5 text-[#F26522]" />;
      case 'name':
        return <User className="w-5 h-5 text-[#F26522]" />;
      case 'payment':
        return <CreditCard className="w-5 h-5 text-[#F26522]" />;
      case 'closed':
        return <Clock className="w-5 h-5 text-amber-600" />;
      default:
        return <AlertCircle className="w-5 h-5 text-[#F26522]" />;
    }
  };

  return (
    <AnimatePresence>
      {reminder && (
        <motion.div
          key="validation-reminder-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="validation-reminder-title"
          aria-describedby="validation-reminder-message"
          data-testid="validation-reminder-modal"
        >
          <motion.div
            key="validation-reminder-card"
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-white border border-[#E6DCD3] text-[#18110D] shadow-2xl overflow-hidden"
          >
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#FFF5ED] border border-[#F5D6BE] flex items-center justify-center shrink-0">
                    {renderIcon(reminder.kind)}
                  </div>
                  <h3
                    id="validation-reminder-title"
                    className="text-base font-extrabold text-[#18110D] leading-snug"
                  >
                    {reminder.title}
                  </h3>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close reminder"
                  className="w-8 h-8 rounded-full bg-[#FAF6F2] hover:bg-[#F3EAE2] border border-[#E6DCD3] text-[#5C493C] flex items-center justify-center shrink-0 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p
                id="validation-reminder-message"
                data-testid="validation-reminder-message"
                className="text-sm text-[#4A3A30] leading-relaxed font-medium"
              >
                {reminder.message}
              </p>

              <div className="flex items-center gap-2.5 pt-1">
                {reminder.onAction && (
                  <button
                    type="button"
                    data-testid="validation-reminder-dismiss-btn"
                    onClick={onClose}
                    className="px-4 py-2.5 rounded-xl bg-[#FAF6F2] hover:bg-[#F3EAE2] border border-[#E6DCD3] text-xs font-bold text-[#5C493C] transition-colors"
                  >
                    Close
                  </button>
                )}

                <button
                  type="button"
                  data-testid="validation-reminder-action-btn"
                  onClick={() => {
                    const cb = reminder.onAction;
                    onClose();
                    cb?.();
                  }}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-[#F26522] hover:bg-[#E04F16] text-white text-xs sm:text-sm font-bold shadow-sm transition-colors"
                >
                  {reminder.actionLabel}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
