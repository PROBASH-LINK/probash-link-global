import { useLabel, useText } from "./Language";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router";

export function WorkspaceFrame({ children }: { children: ReactNode }) {
  const operationalLabel = useLabel();
  const { pathname } = useLocation();
  const t = useText();
  const dialog = useRef<HTMLDialogElement>(null);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    try {
      setCompact(localStorage.getItem("plg.workspace.rail") === "compact");
    } catch {
      /* Device preference is optional. */
    }
  }, []);
  useEffect(() => {
    dialog.current?.close();
  }, [pathname]);
  if (
    !/^\/(?:track|workspace|organization|employee|employment|work|executive|recruitment\/activation|account)(?:\/|$)/.test(
      pathname,
    ) ||
    pathname === "/executive"
  )
    return children;
  const org = /^\/organization\/([\da-f-]{36})(?:\/|$)/i.exec(pathname)?.[1];
  const items = [
    {
      to: "/workspace",
      label: t("My workspaces", "আমার কর্মক্ষেত্র", "مساحات عملي"),
      icon: "▦",
    },
    ...(org
      ? [
          {
            to: "/organization/" + org,
            label: t(
              "Current organization",
              "বর্তমান প্রতিষ্ঠান",
              "المؤسسة الحالية",
            ),
            icon: "▤",
          },
        ]
      : []),
    ...(pathname.startsWith("/executive/")
      ? [
          {
            to: "/executive",
            label: t("Executive overview", "নির্বাহী সারসংক্ষেপ", "لوحة الإدارة"),
            icon: "◇",
          },
        ]
      : []),
    {
      to: "/track",
      label: t("My applications", "আমার আবেদন", "طلباتي"),
      icon: "◷",
    },
    {
      to: "/track/orders",
      label: t("Service orders", "সেবার অর্ডার", "طلبات الخدمة"),
      icon: "◎",
    },
    {
      to: "/account",
      label: t("Profile and security", "প্রোফাইল ও নিরাপত্তা", "الملف والأمان"),
      icon: "◈",
    },
  ];
  const links = items.map((item) => (
    <NavLink
      end
      key={item.to}
      to={item.to}
      aria-label={item.label}
      title={item.label}
    >
      <span aria-hidden="true">{item.icon}</span>
      <b>{item.label}</b>
    </NavLink>
  ));
  return (
    <div
      className={"executiveShell workspaceFrame" + (compact ? " compact" : "")}
    >
      <aside className="deskRail" aria-label={operationalLabel("Workspace navigation")}>
        <div className="railIdentity"><img src="/logos/logo-symbol.png" alt="" width="32" height="32" /><b>PROBASH LINK</b></div>
        <button
          type="button"
          aria-expanded={!compact}
          aria-label={compact ? operationalLabel("Expand sidebar") : operationalLabel("Collapse sidebar")}
          onClick={() => {
            setCompact(!compact);
            try {
              localStorage.setItem(
                "plg.workspace.rail",
                compact ? "expanded" : "compact",
              );
            } catch {
              /* Current tab still works. */
            }
          }}
        >
          {compact ? "▷" : "◁"}
        </button>
        {links}
      </aside>
      <div className="workspaceBody">
        <button
          className="drawerToggle"
          type="button"
          onClick={() => dialog.current?.showModal()}
        >
          {t("Workspace menu", "কর্মক্ষেত্রের মেনু", "قائمة مساحة العمل")}
        </button>
        <dialog
          ref={dialog}
          aria-label={operationalLabel("Workspace navigation")}
          className="deskDrawer"
        >
          <button type="button" onClick={() => dialog.current?.close()}>
            {t("Close menu", "মেনু বন্ধ করুন", "إغلاق القائمة")}
          </button>
          {links}
        </dialog>
        {children}
      </div>
    </div>
  );
}
