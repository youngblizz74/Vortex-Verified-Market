import { useEffect, useRef, useState } from 'react';
import { Bell, X, ArrowRight } from 'lucide-react';
import type { NotificationItem } from '../types/marketplace';
import { PencilSketchFrame, PencilSketchIcon, PencilUnderline } from './PencilSketchDecor';

interface NotificationToastProps {
  notifications: NotificationItem[];
  currentUserUid?: string;
  onOpenNotifications: () => void;
}

export function NotificationToast({ notifications, currentUserUid, onOpenNotifications }: NotificationToastProps) {
  const [activeToast, setActiveToast] = useState<NotificationItem | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);

  useEffect(() => {
    seenIdsRef.current.clear();
    initializedRef.current = false;
  }, [currentUserUid]);

  useEffect(() => {
    if (notifications.length === 0) return;

    if (!initializedRef.current) {
      notifications.forEach((n) => seenIdsRef.current.add(n.id));
      initializedRef.current = true;
      return;
    }

    const freshEvent = notifications.find(
      (n) =>
        !seenIdsRef.current.has(n.id) &&
        ((currentUserUid && n.recipientUid === currentUserUid && !n.read) ||
          n.recipientUid === 'broadcast')
    );

    notifications.forEach((n) => seenIdsRef.current.add(n.id));

    if (freshEvent) {
      setActiveToast(freshEvent);
      const timer = window.setTimeout(() => {
        setActiveToast(null);
      }, 6000);
      return () => window.clearTimeout(timer);
    }
  }, [notifications, currentUserUid]);

  if (!activeToast) return null;

  return (
    <div className="fixed top-16 right-4 sm:right-6 z-50 max-w-sm w-[calc(100%-2rem)] sm:w-full bg-[#191917]/95 bg-[repeating-linear-gradient(-38deg,rgba(245,240,228,0.035)_0px,rgba(245,240,228,0.035)_1px,transparent_1px,transparent_7px)] rounded-sm p-4 sm:p-5 shadow-[0_18px_40px_rgba(0,0,0,0.65)] backdrop-blur-md animate-slide-down -rotate-[0.4deg] overflow-hidden">
      <PencilSketchFrame accent="amber" />
      <div className="relative z-10 flex items-start gap-3">
        <div className="relative w-10 h-10 rounded-sm bg-[#25241F] border border-dashed border-[#E8DFCE]/45 flex items-center justify-center text-[#F5E6C4] shrink-0 rotate-[-2deg]">
          <PencilSketchIcon className="w-6 h-6" />
          <Bell className="w-2.5 h-2.5 text-emerald-300 absolute -top-1 -right-1 animate-bounce" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h4 className="font-display text-xs font-bold text-[#F7F2E7] truncate tracking-wide">
                {activeToast.title}
              </h4>
              <PencilUnderline className="w-24 h-1.5 text-[#F6D365]" />
            </div>
            <button
              type="button"
              onClick={() => setActiveToast(null)}
              className="text-[#BDB6A6] hover:text-[#F7F2E7] p-0.5 shrink-0"
              aria-label="Close notification toast"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-[11px] text-[#CFC8B8] mt-1 line-clamp-2 leading-relaxed">
            {activeToast.message}
          </p>
          <button
            type="button"
            onClick={() => {
              setActiveToast(null);
              onOpenNotifications();
            }}
            className="mt-2.5 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#F6D365] hover:text-[#FDE68A] border-b border-dashed border-[#F6D365]/45 pb-0.5 transition-colors"
          >
            <span>View sketch note</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>
      </div>
    </div>
  );
}
