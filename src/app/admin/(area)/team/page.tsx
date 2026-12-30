import Link from "next/link";
import { AdminButton, AdminForm } from "@/components/admin/admin-form";
import { Card, field, Table, when } from "@/components/admin/parts";
import { createAdminUserAction, resetAdminTotpAction, setAdminUserActiveAction } from "@/lib/actions/admin-actions";
import { adminMay, requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/db";

const PER_PAGE = 100;

export default async function AdminTeamPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  const page = Math.max(1, Math.min(10_000, Number.parseInt(sp.page ?? "1", 10) || 1));
  const where = { ...(sp.action ? { action: sp.action } : {}), ...(sp.who ? { adminUserId: sp.who } : {}) };
  const [team, logs, kinds] = await Promise.all([
    prisma.adminUser.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, name: true, email: true, role: true, isActive: true, totpSecretEnc: true } }),
    prisma.adminAuditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PER_PAGE, take: PER_PAGE + 1, include: { adminUser: { select: { email: true } } } }),
    prisma.adminAuditLog.findMany({ distinct: ["action"], orderBy: { action: "asc" }, select: { action: true } }),
  ]);
  const may = adminMay(admin.role, "PLATFORM");
  const link = (to: number) => `/admin/team?${new URLSearchParams(Object.entries({ ...sp, page: String(to) }).filter((e): e is [string, string] => Boolean(e[1])))}`;
  return (
    <>
      <h1 className="text-3xl font-extrabold">Team and record</h1>
      <Card title="Team">
        <Table label="Team" head={["Name", "Email", "Role", "Authenticator app", ""]} empty="" rows={team.map((t) => [t.name, t.email, `${t.role.toLowerCase().replace("_", " ")}${t.isActive ? "" : ", switched off"}`, t.totpSecretEnc ? "connected" : "not yet", may && t.id !== admin.id && (
          <span key="a" className="flex flex-wrap gap-4">
            <AdminButton action={setAdminUserActiveAction.bind(null, t.id, !t.isActive)} label={t.isActive ? "Switch off" : "Switch on"} name={t.email} confirm={t.isActive ? `${t.email} is signed out at once. Go on?` : undefined} />
            {t.totpSecretEnc && <AdminButton action={resetAdminTotpAction.bind(null, t.id)} label="Connect a new app" name={t.email} confirm="Only when the person has really lost the phone. Have you talked to them?" />}
          </span>
        )])} />
        {may && (
          <AdminForm action={createAdminUserAction} label="Add to the team" className="grid items-end gap-3 border-t border-neutral-100 pt-4 sm:grid-cols-4">
            <label className="block text-xs text-neutral-700">Name<input name="name" required maxLength={80} className={field} /></label>
            <label className="block text-xs text-neutral-700">Email<input name="email" type="email" required className={field} /></label>
            <label className="block text-xs text-neutral-700">Role<select name="role" defaultValue="SUPPORT" className={field}><option value="SUPPORT">Support: stores</option><option value="FINANCE">Finance: trials, plans, codes</option><option value="SUPER_ADMIN">Super admin: everything</option></select></label>
          </AdminForm>
        )}
      </Card>
      <Card title="Record of everything the team did">
        <form className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-neutral-700">What<select name="action" defaultValue={sp.action ?? ""} className={field}><option value="">Everything</option>{kinds.map((k) => <option key={k.action} value={k.action}>{k.action.toLowerCase().replaceAll("_", " ")}</option>)}</select></label>
          <label className="text-xs text-neutral-700">Who<select name="who" defaultValue={sp.who ?? ""} className={field}><option value="">Everybody</option>{team.map((t) => <option key={t.id} value={t.id}>{t.email}</option>)}</select></label>
          <button type="submit" className="min-h-10 rounded-lg border border-neutral-900 px-4 text-sm">Show</button>
        </form>
        <Table label="Record" head={["When", "Who", "What", "On", "Details"]} empty="Nothing yet." rows={logs.slice(0, PER_PAGE).map((l) => [when(l.createdAt), l.adminUser.email, l.action.toLowerCase().replaceAll("_", " "), l.targetType === "Store" && l.targetId ? <Link key="s" href={`/admin/stores/${l.targetId}`} className="underline">store</Link> : l.targetType, <code key="m" className="text-xs break-all">{l.metadata ? JSON.stringify(l.metadata) : ""}</code>])} />
        <nav aria-label="Pages" className="flex gap-4 text-sm">{page > 1 && <Link href={link(page - 1)} className="underline">Newer</Link>}{logs.length > PER_PAGE && <Link href={link(page + 1)} className="underline">Older</Link>}</nav>
      </Card>
    </>
  );
}
