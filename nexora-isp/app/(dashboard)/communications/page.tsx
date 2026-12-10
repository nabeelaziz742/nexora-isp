"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";

import {
  communicationsService,
  type CommunicationDashboard,
  type CommunicationDashboardScheduleItem,
} from "@/services/communications.service";

import {
  Activity,
  CalendarClock,
  CheckCircle2,
  Clock3,
  FileText,
  Gauge,
  Mail,
  MessageCircle,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  Smartphone,
  TrendingUp,
  XCircle,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-PK", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getOverviewCards(dashboard: CommunicationDashboard | null) {
  return [
    {
      title: "Messages Today",
      value: (dashboard?.messages_today ?? 0).toLocaleString(),
      description: "All providers",
      color: "text-cyan-400",
      icon: Activity,
    },
    {
      title: "Delivered",
      value: (dashboard?.delivered ?? 0).toLocaleString(),
      description: "Successful deliveries",
      color: "text-green-400",
      icon: CheckCircle2,
    },
    {
      title: "Failed",
      value: (dashboard?.failed ?? 0).toLocaleString(),
      description: "Need retry",
      color: "text-red-400",
      icon: XCircle,
    },
    {
      title: "Pending Queue",
      value: (dashboard?.pending ?? 0).toLocaleString(),
      description: "Waiting to send",
      color: "text-amber-400",
      icon: Clock3,
    },
    {
      title: "Scheduled Jobs",
      value: (dashboard?.scheduled_jobs ?? 0).toLocaleString(),
      description: "Active schedules",
      color: "text-purple-400",
      icon: CalendarClock,
    },
    {
      title: "Templates",
      value: (dashboard?.templates ?? 0).toLocaleString(),
      description: "Active templates",
      color: "text-blue-400",
      icon: FileText,
    },
    {
      title: "Success Rate",
      value: `${dashboard?.success_rate ?? 0}%`,
      description: "Completed deliveries",
      color: "text-green-400",
      icon: TrendingUp,
    },
    {
      title: "Broadcasts",
      value: (dashboard?.broadcasts_this_month ?? 0).toLocaleString(),
      description: "This month",
      color: "text-orange-400",
      icon: Send,
    },
    {
      title: "Automations",
      value: (dashboard?.automations?.active ?? 0).toLocaleString(),
      description: "Enabled",
      color: "text-emerald-400",
      icon: ShieldCheck,
    },
  ];
}

const quickActions = [
  {
    title: "Templates",
    href: "/communications/templates",
    icon: FileText,
    description: "Create reusable communication templates.",
  },
  {
    title: "Broadcast",
    href: "/communications/broadcast",
    icon: Send,
    description: "Send announcements to customers.",
  },
  {
    title: "Schedules",
    href: "/communications/schedules",
    icon: CalendarClock,
    description: "Manage recurring reminders.",
  },
  {
    title: "Logs",
    href: "/communications/logs",
    icon: Activity,
    description: "View delivery history.",
  },
  {
    title: "Settings",
    href: "/communications/settings",
    icon: Settings,
    description: "Configure providers.",
  },
];

function getProviderCards(dashboard: CommunicationDashboard | null) {
  const detailsMap = new Map(
    (dashboard?.provider_details ?? []).map((p) => [p.provider_type, p]),
  );
  const wa = detailsMap.get("WHATSAPP");
  const sms = detailsMap.get("SMS");
  const email = detailsMap.get("EMAIL");

  const waConnected = wa?.is_connected ?? Boolean(dashboard?.providers.whatsapp);
  const smsConnected = sms?.is_connected ?? Boolean(dashboard?.providers.sms);
  const emailConnected = email?.is_connected ?? Boolean(dashboard?.providers.email);

  return [
    {
      name: "WhatsApp",
      icon: MessageCircle,
      status: waConnected ? "Connected" : "Disconnected",
      color: waConnected ? "text-green-400" : "text-red-400",
      providerName: wa?.name ?? "Not configured",
      lastCheck: formatShortTime(wa?.last_health_check),
      messagesCount: wa?.messages_count ?? 0,
    },
    {
      name: "SMS",
      icon: Smartphone,
      status: smsConnected ? "Connected" : "Disconnected",
      color: smsConnected ? "text-cyan-400" : "text-red-400",
      providerName: sms?.name ?? "Not configured",
      lastCheck: formatShortTime(sms?.last_health_check),
      messagesCount: sms?.messages_count ?? 0,
    },
    {
      name: "Email",
      icon: Mail,
      status: emailConnected ? "Connected" : "Disconnected",
      color: emailConnected ? "text-blue-400" : "text-red-400",
      providerName: email?.name ?? "Not configured",
      lastCheck: formatShortTime(email?.last_health_check),
      messagesCount: email?.messages_count ?? 0,
    },
  ];
}

function getActivityStatusStyle(status: string) {
  const normalized = status.toUpperCase();
  if (normalized === "DELIVERED" || normalized === "SENT" || normalized === "READ") {
    return {
      label: normalized === "SENT" ? "Sent" : "Delivered",
      badge: "border-green-400/30 bg-green-400/10 text-green-400",
      icon: CheckCircle2,
    };
  }
  if (normalized === "FAILED") {
    return {
      label: "Failed",
      badge: "border-red-400/30 bg-red-400/10 text-red-400",
      icon: XCircle,
    };
  }
  return {
    label: status.charAt(0).toUpperCase() + status.slice(1).toLowerCase(),
    badge: "border-amber-400/30 bg-amber-400/10 text-amber-400",
    icon: Clock3,
  };
}

const USAGE_COLORS: Record<string, string> = {
  WhatsApp: "bg-green-400",
  SMS: "bg-cyan-400",
  Email: "bg-blue-400",
};

export default function CommunicationsPage() {
  const [dashboard, setDashboard] = useState<CommunicationDashboard | null>(null);
  const [schedules, setSchedules] = useState<CommunicationDashboardScheduleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const loadDashboard = useCallback(async () => {
    try {
      setLoading(true);
      const data = await communicationsService.getDashboard();
      setDashboard(data);
      setSchedules(data.schedules ?? []);
      setError("");
    } catch (err) {
      console.error(err);
      setError("Failed to load dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  async function toggleJob(job: CommunicationDashboardScheduleItem) {
    setTogglingId(job.id);
    try {
      const updated = await communicationsService.updateSchedule(job.id, {
        is_enabled: !job.is_enabled,
      });
      setSchedules((current) =>
        current.map((item) =>
          item.id === job.id ? { ...item, is_enabled: updated.is_enabled } : item,
        ),
      );
      setDashboard((prev) =>
        prev
          ? {
              ...prev,
              scheduled_jobs: Math.max(
                0,
                prev.scheduled_jobs + (updated.is_enabled ? 1 : -1),
              ),
            }
          : prev,
      );
    } catch (err) {
      console.error(err);
      setError("Failed to update schedule.");
    } finally {
      setTogglingId(null);
    }
  }

  const overviewCards = useMemo(() => getOverviewCards(dashboard), [dashboard]);
  const providerCards = useMemo(() => getProviderCards(dashboard), [dashboard]);

  const connectedCount = useMemo(
    () => providerCards.filter((p) => p.status === "Connected").length,
    [providerCards],
  );

  const communicationHealth = useMemo(
    () => [
      {
        label: "Pending Queue",
        value: String(dashboard?.pending ?? 0),
        tone: (dashboard?.pending ?? 0) > 0 ? "text-amber-400" : "text-green-400",
      },
      {
        label: "Providers Online",
        value: `${connectedCount} / 3`,
        tone: connectedCount > 0 ? "text-green-400" : "text-[#94A3B8]",
      },
      {
        label: "Active Automations",
        value: String(dashboard?.automations?.active ?? 0),
        tone: "text-cyan-400",
      },
      {
        label: "Failed Messages",
        value: String(dashboard?.failed ?? 0),
        tone: (dashboard?.failed ?? 0) > 0 ? "text-red-400" : "text-green-400",
      },
    ],
    [dashboard, connectedCount],
  );

  const usageDistribution = dashboard?.usage_distribution ?? [
    { name: "WhatsApp", count: 0, value: 0 },
    { name: "SMS", count: 0, value: 0 },
    { name: "Email", count: 0, value: 0 },
  ];

  const recentActivity = dashboard?.recent_activity ?? [];
  const recentBroadcasts = dashboard?.recent_broadcasts ?? [];
  const deliveryTrend = dashboard?.delivery_trend ?? [];

  const automationOverview = [
    {
      label: "Active Rules",
      value: (dashboard?.automations?.active ?? 0).toLocaleString(),
      color: "text-emerald-400",
    },
    {
      label: "Disabled Rules",
      value: (dashboard?.automations?.disabled ?? 0).toLocaleString(),
      color: "text-[#64748B]",
    },
    {
      label: "Executed Today",
      value: (dashboard?.automations?.executed_today ?? 0).toLocaleString(),
      color: "text-cyan-400",
    },
    {
      label: "Queued",
      value: (dashboard?.automations?.queued ?? 0).toLocaleString(),
      color: "text-amber-400",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.20em] text-green-400">
            Communication
          </p>
          <h1 className="mt-2 text-2xl font-semibold text-[#F8FAFC]">
            Communication Center
          </h1>
          <p className="mt-2 text-sm text-[#64748B]">
            Centralized WhatsApp messaging, automation, reminders and customer communications.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="flex items-center gap-2 border border-[#202938] bg-[#0D1117] px-4 py-2 text-xs font-medium text-[#94A3B8] transition-all duration-200 hover:border-[#3B82F6] hover:text-white"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>

          <Link
            href="/communications/templates/create"
            className="flex items-center gap-2 border border-[#202938] bg-[#0D1117] px-4 py-2 text-xs font-medium text-[#94A3B8] transition-all duration-200 hover:border-[#3B82F6] hover:text-white"
          >
            <FileText className="h-4 w-4" />
            Create Template
          </Link>

          <Link
            href="/communications/broadcast"
            className="flex items-center gap-2 bg-green-500 px-4 py-2 text-xs font-semibold text-black transition-all duration-200 hover:bg-green-400"
          >
            <Send className="h-4 w-4" />
            New Broadcast
          </Link>
        </div>
      </div>

      {error && (
        <div className="border border-red-400/30 bg-red-400/10 px-4 py-3 text-xs text-red-400">
          {error}
        </div>
      )}

      {loading && (
        <div className="rounded border border-[#202938] bg-[#0D1117] p-6 text-center text-[#94A3B8]">
          Loading Communication Dashboard...
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {overviewCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.title}
              className="border border-[#202938] bg-[#0D1117] p-5 transition-all duration-200 hover:border-[#3B82F6]"
            >
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.15em] text-[#64748B]">
                    {card.title}
                  </p>
                  <h2 className={`mt-4 text-3xl font-semibold ${card.color}`}>
                    {card.value}
                  </h2>
                  <p className="mt-3 text-xs text-[#64748B]">{card.description}</p>
                </div>

                <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#202938] bg-[#111827]">
                  <Icon className={`h-5 w-5 ${card.color}`} />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid gap-6 xl:grid-cols-[420px_minmax(0,1fr)]">
        <div className="border border-[#202938] bg-[#0D1117]">
          <div className="border-b border-[#202938] px-5 py-4">
            <h2 className="text-sm font-semibold text-white">Quick Actions</h2>
          </div>

          <div className="space-y-3 p-4">
            {quickActions.map((action) => {
              const Icon = action.icon;
              return (
                <Link
                  key={action.title}
                  href={action.href}
                  className="flex items-center gap-4 border border-[#202938] bg-[#080B10] p-4 transition-all duration-200 hover:border-[#3B82F6] hover:bg-[#111827]"
                >
                  <div className="flex h-11 w-11 items-center justify-center bg-[#111827]">
                    <Icon className="h-5 w-5 text-blue-400" />
                  </div>
                  <div>
                    <h3 className="text-sm font-medium text-white">{action.title}</h3>
                    <p className="mt-1 text-xs text-[#64748B]">{action.description}</p>
                  </div>
                </Link>
              );
            })}
          </div>

          <div className="border-t border-[#202938]">
            <div className="border-b border-[#202938] px-5 py-4">
              <h2 className="text-sm font-semibold text-white">Communication Health</h2>
            </div>

            <div className="grid grid-cols-2 gap-3 p-4">
              {communicationHealth.map((item) => (
                <div key={item.label} className="border border-[#202938] bg-[#080B10] p-4">
                  <p className="text-[10px] uppercase tracking-[0.15em] text-[#64748B]">
                    {item.label}
                  </p>
                  <p className={`mt-3 text-sm font-semibold ${item.tone}`}>{item.value}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-[#202938]">
            <div className="border-b border-[#202938] px-5 py-4">
              <h2 className="text-sm font-semibold text-white">Usage Distribution</h2>
              <p className="mt-1 text-xs text-[#64748B]">Share of messages by provider.</p>
            </div>

            <div className="space-y-4 p-4">
              {usageDistribution.map((item) => (
                <div key={item.name}>
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="text-[#94A3B8]">{item.name}</span>
                    <span className="font-medium text-white">
                      {item.value}% ({item.count})
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#111827]">
                    <div
                      className={`h-full rounded-full ${USAGE_COLORS[item.name] ?? "bg-slate-400"}`}
                      style={{ width: `${item.value}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-6">
          <div className="border border-[#202938] bg-[#0D1117]">
            <div className="flex items-center justify-between border-b border-[#202938] px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-white">Communication Providers</h2>
                <p className="mt-1 text-xs text-[#64748B]">Current messaging infrastructure.</p>
              </div>
              <MessageCircle className="h-5 w-5 text-green-400" />
            </div>

            <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-3">
              {providerCards.map((provider) => {
                const Icon = provider.icon;
                return (
                  <div key={provider.name} className="border border-[#202938] bg-[#080B10] p-4">
                    <div className="flex items-center gap-4">
                      <div className="flex h-11 w-11 items-center justify-center bg-[#111827]">
                        <Icon className={`h-5 w-5 ${provider.color}`} />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-medium text-white">{provider.name}</h3>
                        <p className={`mt-1 text-xs ${provider.color}`}>{provider.status}</p>
                      </div>
                    </div>

                    <div className="mt-4 space-y-2 border-t border-[#202938] pt-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#64748B]">Provider</span>
                        <span className="truncate text-[#94A3B8]">{provider.providerName}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#64748B]">Last Check</span>
                        <span className="text-[#94A3B8]">{provider.lastCheck}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#64748B]">Messages</span>
                        <span className="text-[#94A3B8]">{provider.messagesCount}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-3 gap-4 border-t border-[#202938] p-5">
              <div className="border border-[#202938] bg-[#080B10] p-4">
                <p className="text-[10px] uppercase tracking-[0.15em] text-[#64748B]">Queue</p>
                <h3 className="mt-3 text-lg font-semibold text-blue-400">
                  {(dashboard?.pending ?? 0).toLocaleString()}
                </h3>
              </div>

              <div className="border border-[#202938] bg-[#080B10] p-4">
                <p className="text-[10px] uppercase tracking-[0.15em] text-[#64748B]">Success</p>
                <h3 className="mt-3 text-lg font-semibold text-green-400">
                  {dashboard?.success_rate ?? 0}%
                </h3>
              </div>

              <div className="border border-[#202938] bg-[#080B10] p-4">
                <p className="text-[10px] uppercase tracking-[0.15em] text-[#64748B]">Failed</p>
                <h3 className="mt-3 text-lg font-semibold text-red-400">
                  {(dashboard?.failed ?? 0).toLocaleString()}
                </h3>
              </div>
            </div>
          </div>

          <div className="border border-[#202938] bg-[#0D1117]">
            <div className="flex items-center justify-between border-b border-[#202938] px-5 py-4">
              <h2 className="text-sm font-semibold text-white">Recent Communication Activity</h2>
              <Link href="/communications/logs" className="text-xs text-cyan-400 hover:underline">
                View All Logs
              </Link>
            </div>

            {recentActivity.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#64748B]">No activity yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#202938] text-[10px] uppercase tracking-[0.15em] text-[#64748B]">
                      <th className="px-5 py-3 font-medium">Customer</th>
                      <th className="px-5 py-3 font-medium">Type</th>
                      <th className="px-5 py-3 font-medium">Provider</th>
                      <th className="px-5 py-3 font-medium">Status</th>
                      <th className="px-5 py-3 font-medium">Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentActivity.map((item) => {
                      const statusStyle = getActivityStatusStyle(item.status);
                      const StatusIcon = statusStyle.icon;
                      return (
                        <tr
                          key={item.id}
                          className="border-b border-[#202938] last:border-b-0"
                        >
                          <td className="px-5 py-3 text-white">{item.customer}</td>
                          <td className="px-5 py-3 text-[#94A3B8]">{item.type}</td>
                          <td className="px-5 py-3 text-[#94A3B8]">{item.provider}</td>
                          <td className="px-5 py-3">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${statusStyle.badge}`}
                            >
                              <StatusIcon className="h-3 w-3" />
                              {statusStyle.label}
                            </span>
                          </td>
                          <td className="px-5 py-3 text-[#64748B]">
                            {formatShortTime(item.created_at)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="border border-[#202938] bg-[#0D1117]">
            <div className="flex items-center justify-between border-b border-[#202938] px-5 py-4">
              <h2 className="text-sm font-semibold text-white">Scheduled Jobs</h2>
              <Link
                href="/communications/schedules"
                className="text-xs text-cyan-400 hover:underline"
              >
                Manage Schedules
              </Link>
            </div>

            {schedules.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#64748B]">
                No scheduled jobs configured.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
                {schedules.map((job) => (
                  <div key={job.id} className="border border-[#202938] bg-[#080B10] p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-medium text-white">{job.title}</h3>
                        <p className="mt-1 text-xs text-[#64748B]">{job.frequency}</p>
                      </div>

                      <button
                        type="button"
                        disabled={togglingId === job.id}
                        onClick={() => void toggleJob(job)}
                        aria-pressed={job.is_enabled}
                        className={`relative h-5 w-9 shrink-0 rounded-full transition-colors duration-200 disabled:opacity-50 ${
                          job.is_enabled ? "bg-green-500" : "bg-[#202938]"
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform duration-200 ${
                            job.is_enabled ? "translate-x-4" : "translate-x-0.5"
                          }`}
                        />
                      </button>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-[#202938] pt-3 text-xs">
                      <div>
                        <p className="text-[#64748B]">Next Run</p>
                        <p className="mt-1 text-[#94A3B8]">{formatShortTime(job.next_run)}</p>
                      </div>

                      <span
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                          job.is_enabled
                            ? "border-green-400/30 bg-green-400/10 text-green-400"
                            : "border-[#202938] bg-[#111827] text-[#64748B]"
                        }`}
                      >
                        {job.is_enabled ? "Active" : "Paused"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border border-[#202938] bg-[#0D1117]">
            <div className="border-b border-[#202938] px-5 py-4">
              <h2 className="text-sm font-semibold text-white">Automation Overview</h2>
            </div>

            <div className="grid grid-cols-2 gap-4 p-5 sm:grid-cols-4">
              {automationOverview.map((item) => (
                <div key={item.label} className="border border-[#202938] bg-[#080B10] p-4">
                  <p className="text-[10px] uppercase tracking-[0.15em] text-[#64748B]">
                    {item.label}
                  </p>
                  <h3 className={`mt-3 text-2xl font-semibold ${item.color}`}>
                    {item.value}
                  </h3>
                </div>
              ))}
            </div>
          </div>

          <div className="border border-[#202938] bg-[#0D1117]">
            <div className="border-b border-[#202938] px-5 py-4">
              <h2 className="text-sm font-semibold text-white">Recent Broadcasts</h2>
            </div>

            {recentBroadcasts.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#64748B]">No broadcasts sent yet.</div>
            ) : (
              <div className="divide-y divide-[#202938]">
                {recentBroadcasts.map((broadcast) => (
                  <div
                    key={`${broadcast.title}-${broadcast.created_at}`}
                    className="flex items-center justify-between px-5 py-4"
                  >
                    <div className="flex items-center gap-4">
                      <div className="flex h-10 w-10 items-center justify-center bg-[#111827]">
                        <Send className="h-4 w-4 text-orange-400" />
                      </div>
                      <div>
                        <h3 className="text-sm font-medium text-white">{broadcast.title}</h3>
                        <p className="mt-1 text-xs text-[#64748B]">{broadcast.audience}</p>
                      </div>
                    </div>

                    <span
                      className={`text-xs font-medium ${
                        broadcast.status === "Failed"
                          ? "text-red-400"
                          : broadcast.status === "Queued"
                            ? "text-amber-400"
                            : "text-green-400"
                      }`}
                    >
                      {broadcast.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border border-[#202938] bg-[#0D1117]">
            <div className="flex items-center justify-between border-b border-[#202938] px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-white">Message Delivery Trend</h2>
                <p className="mt-1 text-xs text-[#64748B]">Messages sent, last 7 days.</p>
              </div>

              <div className="flex items-center gap-2 text-xs text-[#64748B]">
                <Gauge className="h-4 w-4" />
                7 Days
              </div>
            </div>

            <div className="h-64 p-5">
              {deliveryTrend.length === 0 ? (
                <div className="flex h-full items-center justify-center text-xs text-[#64748B]">
                  No activity yet.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={deliveryTrend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#202938" vertical={false} />
                    <XAxis
                      dataKey="day"
                      stroke="#64748B"
                      fontSize={11}
                      tickLine={false}
                      axisLine={{ stroke: "#202938" }}
                    />
                    <YAxis
                      allowDecimals={false}
                      stroke="#64748B"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      width={40}
                    />
                    <Tooltip
                      contentStyle={{
                        background: "#0D1117",
                        border: "1px solid #202938",
                        borderRadius: 0,
                        fontSize: 12,
                        color: "#F8FAFC",
                      }}
                      labelStyle={{ color: "#94A3B8" }}
                    />
                    <Line
                      type="monotone"
                      dataKey="messages"
                      stroke="#22D3EE"
                      strokeWidth={2}
                      dot={{ r: 3, fill: "#22D3EE" }}
                      activeDot={{ r: 5 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
