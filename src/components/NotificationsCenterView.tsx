import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellRing,
  CheckCheck,
  Crown,
  Megaphone,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wallet,
} from 'lucide-react';
import type { NotificationItem, NotificationKind } from '../types/marketplace';
import type { BrowserNotifPermission } from '../lib/notifications';
import { formatDate } from '../lib/format';
import {
  PencilSketchFrame,
  PencilSketchIcon,
  PencilUnderline,
  type PencilAccent,
} from './PencilSketchDecor';

interface NotificationsCenterViewProps {
  notifications: NotificationItem[];
  unreadCount: number;
  notificationPermission?: BrowserNotifPermission;
  onEnableNotifications?: () => void;
  onBack: () => void;
  onNotificationClick: (notif: NotificationItem) => void;
  onMarkAllRead: () => void;
}

type FilterKey = 'all' | 'unread' | 'updates' | 'vip' | 'announcements';

function getKindMeta(type: NotificationKind): {
  label: string;
  Icon: typeof Crown;
  iconClass: string;
  accent: PencilAccent;
} {
  if (type.startsWith('vip_')) {
    return {
      label: 'VIP',
      Icon: Crown,
      iconClass: 'text-[#FDE68A] bg-[#292519] border-dashed border-[#FCD34D]/55',
      accent: 'amber',
    };
  }
  if (type === 'approval' || type === 'rejection') {
    return {
      label: type === 'approval' ? 'Approved' : 'Review',
      Icon: ShieldCheck,
      iconClass:
        type === 'approval'
          ? 'text-emerald-200 bg-[#192620] border-dashed border-emerald-400/55'
          : 'text-rose-200 bg-[#28191D] border-dashed border-rose-400/55',
      accent: type === 'approval' ? 'emerald' : 'rose',
    };
  }
  if (type === 'refund_request' || type === 'refund_resolved' || type === 'payout_update') {
    return {
      label: 'Payments',
      Icon: Wallet,
      iconClass: 'text-[#F5E6C4] bg-[#24231E] border-dashed border-[#D6CFC2]/50',
      accent: 'graphite',
    };
  }
  if (type === 'release' || type === 'update') {
    return {
      label: type === 'release' ? 'New Release' : 'Update',
      Icon: RefreshCw,
      iconClass: 'text-emerald-200 bg-[#192620] border-dashed border-emerald-400/55',
      accent: 'emerald',
    };
  }
  if (type === 'announcement') {
    return {
      label: 'Announcement',
      Icon: Megaphone,
      iconClass: 'text-[#FDE68A] bg-[#26231B] border-dashed border-[#FCD34D]/45',
      accent: 'amber',
    };
  }
  return {
    label: 'Account',
    Icon: Sparkles,
    iconClass: 'text-[#E5E0D5] bg-[#22211D] border-dashed border-[#D6CFC2]/45',
    accent: 'graphite',
  };
}

export function NotificationsCenterView({
  notifications,
  unreadCount,
  notificationPermission = 'unsupported',
  onEnableNotifications,
  onBack,
  onNotificationClick,
  onMarkAllRead,
}: NotificationsCenterViewProps) {
  const [filter, setFilter] = useState<FilterKey>('all');

  const filtered = useMemo(() => {
    return notifications.filter((n) => {
      const isUnread = !n.read && n.recipientUid !== 'broadcast';
      if (filter === 'unread') return isUnread;
      if (filter === 'updates') {
        return n.type === 'release' || n.type === 'update' || n.type === 'approval' || n.type === 'rejection';
      }
      if (filter === 'vip') {
        return n.type.startsWith('vip_');
      }
      if (filter === 'announcements') {
        return n.type === 'announcement' || n.recipientUid === 'broadcast';
      }
      return true;
    });
  }, [notifications, filter]);

  const filters: Array<{ key: FilterKey; label: string; count?: number }> = [
    { key: 'all', label: 'Zote', count: notifications.length },
    { key: 'unread', label: 'Hazijasomwa', count: unreadCount },
    { key: 'updates', label: 'Updates & Apps' },
    { key: 'vip', label: 'VIP & Ofa' },
    { key: 'announcements', label: 'Matangazo' },
  ];

  return (
    <div className="max-w-3xl mx-auto space-y-6 pb-20">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-[#D6CFC2]/25 pb-5">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="w-10 h-10 rounded-sm bg-[#1B1A17] hover:bg-[#24231E] border border-dashed border-[#D6CFC2]/40 flex items-center justify-center text-[#F5F0E4] transition-colors shrink-0"
            aria-label="Back"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F7F2E7] truncate flex items-center gap-2.5">
              <PencilSketchIcon className="w-7 h-7 shrink-0" />
              <span>Notification Center</span>
              {unreadCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[24px] h-6 px-2 rounded-sm border border-dashed border-[#6EE7B7] bg-[#192620] text-[#6EE7B7] text-xs font-bold tabular-nums">
                  {unreadCount}
                </span>
              )}
            </h1>
            <PencilUnderline className="w-44 h-2 text-[#D6CFC2]/70 mt-0.5" />
            <p className="text-xs text-[#BDB6A6] mt-1">
              Arifa zote za akaunti, updates za apps, malipo, VIP na matangazo ya Vortex.
            </p>
          </div>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={onMarkAllRead}
            className="relative inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-[#1B221D] hover:bg-[#222B24] border border-dashed border-[#6EE7B7]/55 text-xs font-semibold text-[#A7F3D0] transition-colors shrink-0"
          >
            <CheckCheck className="w-4 h-4" />
            <span>Soma Zote</span>
          </button>
        )}
      </div>

      {notificationPermission !== 'unsupported' &&
        notificationPermission !== 'granted' &&
        onEnableNotifications && (
          <div className="relative rounded-sm bg-[#181B18] bg-[repeating-linear-gradient(-40deg,rgba(245,240,228,0.03)_0px,rgba(245,240,228,0.03)_1px,transparent_1px,transparent_8px)] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 overflow-hidden">
            <PencilSketchFrame accent="emerald" />
            <div className="relative z-10 flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-sm bg-[#1F2721] border border-dashed border-[#6EE7B7]/50 flex items-center justify-center text-[#A7F3D0] shrink-0">
                <BellRing className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#F7F2E7]">
                  {notificationPermission === 'denied'
                    ? 'Notifications Blocked in Browser'
                    : 'Turn On Live Event Alerts'}
                </p>
                <p className="text-xs text-[#CFC8B8] mt-0.5">
                  {notificationPermission === 'denied'
                    ? 'Allow notifications in your browser site settings so new app drops and updates reach your device.'
                    : 'Get instant device alerts for new app releases, updates, VIP offers, and account activity.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onEnableNotifications}
              className="relative z-10 self-start sm:self-center inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-[#F5EFE2] hover:bg-white text-[#181714] border border-dashed border-[#181714] text-xs font-bold transition-colors shrink-0"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>
                {notificationPermission === 'denied' ? 'How to Enable' : 'Allow Notifications'}
              </span>
            </button>
          </div>
        )}

      {/* Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {filters.map((item) => {
          const active = filter === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setFilter(item.key)}
              className={`px-3.5 py-2 rounded-sm text-xs font-semibold whitespace-nowrap shrink-0 transition-colors border border-dashed ${
                active
                  ? 'bg-[#F5EFE2] text-[#181714] border-[#F5EFE2] shadow-sm'
                  : 'bg-[#1A1916] text-[#BDB6A6] hover:text-[#F7F2E7] border-[#D6CFC2]/30 hover:border-[#D6CFC2]/60'
              }`}
            >
              {item.label}
              {typeof item.count === 'number' ? ` (${item.count})` : ''}
            </button>
          );
        })}
      </div>

      {/* List */}
      {filtered.length === 0 ? (
        <div className="relative py-16 px-6 rounded-sm bg-[#181714] bg-[repeating-linear-gradient(-42deg,rgba(245,240,228,0.025)_0px,rgba(245,240,228,0.025)_1px,transparent_1px,transparent_8px)] text-center space-y-3 overflow-hidden">
          <PencilSketchFrame accent="graphite" />
          <div className="relative z-10 w-14 h-14 rounded-sm bg-[#22211D] border border-dashed border-[#D6CFC2]/40 flex items-center justify-center mx-auto text-[#E5E0D5]">
            <PencilSketchIcon className="w-7 h-7" />
          </div>
          <h2 className="relative z-10 text-base font-bold text-[#F7F2E7]">
            {filter === 'unread' ? 'Umeshasoma arifa zote!' : 'Hakuna arifa kwenye kategoria hii'}
          </h2>
          <p className="relative z-10 text-xs text-[#BDB6A6] max-w-sm mx-auto">
            Utapata arifa hapa pindi apps zinapopata updates, malipo yakikamilika, au admin akitoa matangazo mapya.
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {filtered.map((n, index) => {
            const isUnread = !n.read && n.recipientUid !== 'broadcast';
            const meta = getKindMeta(n.type);
            const Icon = meta.Icon;
            const tiltClass = index % 2 === 0 ? 'hover:-rotate-[0.25deg]' : 'hover:rotate-[0.25deg]';
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => onNotificationClick(n)}
                className={`relative w-full text-left p-4 sm:p-5 rounded-sm transition-all flex items-start gap-3.5 overflow-hidden ${tiltClass} ${
                  isUnread
                    ? 'bg-[#1B1D19] bg-[linear-gradient(to_bottom,transparent_23px,rgba(245,240,228,0.045)_24px)] bg-[length:100%_24px]'
                    : 'bg-[#161614] bg-[repeating-linear-gradient(-45deg,rgba(245,240,228,0.02)_0px,rgba(245,240,228,0.02)_1px,transparent_1px,transparent_8px)]'
                }`}
              >
                <PencilSketchFrame accent={isUnread ? meta.accent : 'graphite'} />

                <div
                  className={`relative z-10 w-10 h-10 rounded-sm border flex items-center justify-center shrink-0 rotate-[-2deg] ${meta.iconClass}`}
                >
                  <Icon className="w-4 h-4" />
                </div>

                <div className="relative z-10 min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        {isUnread && (
                          <span
                            className="w-2.5 h-2.5 rounded-full border border-[#181714] bg-[#FCD34D] shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        <h3
                          className={`text-sm font-semibold truncate ${
                            isUnread ? 'text-[#F7F2E7]' : 'text-[#DFD9CB]'
                          }`}
                        >
                          {n.title}
                        </h3>
                      </div>
                      {isUnread && <PencilUnderline className="w-28 h-1.5 text-[#FCD34D]/80 mt-0.5" />}
                    </div>
                    <span className="font-mono-nums text-[10px] text-[#BDB6A6] shrink-0 border-b border-dotted border-[#D6CFC2]/30">
                      {formatDate(n.createdAt)}
                    </span>
                  </div>

                  <p className="text-xs text-[#C7C0B0] leading-relaxed">{n.message}</p>

                  <div className="flex items-center gap-2 pt-1.5">
                    <span className="px-2 py-0.5 rounded-sm border border-dashed border-[#D6CFC2]/30 text-[10px] font-semibold uppercase tracking-wider text-[#D6CFC2]">
                      {meta.label}
                    </span>
                    {n.linkAppId && (
                      <span className="text-[10px] font-semibold text-[#6EE7B7] border-b border-dashed border-[#6EE7B7]/45">
                        · Fungua app →
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
