import { Ellipsis, LogOut, PanelLeft } from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import type { AuthClient } from "../authClient";
import type { User } from "../types/workspace";
import { Dialog } from "./Dialog";
import { Menu } from "./Menu";

export type Account = {
  user: User;
  apiFetch: AuthClient["apiFetch"];
  loggingOut: boolean;
  logoutFailed: boolean;
  onLogout: () => void;
};

type ShellProps = {
  account: Account;
  navigation: (close: () => void) => ReactNode;
  onHome: () => void;
  children: ReactNode;
};

const ShellContext = createContext<{ toggle: () => void; logoutFailed: boolean } | null>(null);

export function Shell({ account, navigation, onHome, children }: ShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const { user, onLogout, loggingOut, logoutFailed } = account;

  function toggle() {
    if (window.matchMedia("(max-width: 760px)").matches) setMobile(true);
    else setCollapsed(false);
  }

  const brand = (
    <button type="button" className="ws-home" title="回到首页" onClick={() => { setMobile(false); onHome(); }}>
      GLADE
    </button>
  );

  function sidebar(onClose: () => void) {
    return (
      <>
        <nav className="ws-nav" aria-label="工作区导航">{navigation(onClose)}</nav>
        <div className="ws-account">
          <Menu label="个人菜单" className="ws-profile" trigger={
            <>
              <span className="ws-avatar">{Array.from(user.username)[0].toUpperCase()}</span>
              <span className="ws-cut">{user.username}</span>
              <Ellipsis />
            </>
          }>
            <div className="ws-identity"><strong>{user.username}</strong>{user.email && <small>{user.email}</small>}</div>
            <button type="button" disabled={loggingOut} onClick={() => { onClose(); onLogout(); }}>
              <LogOut />{loggingOut ? "正在退出…" : "退出登录"}
            </button>
          </Menu>
        </div>
      </>
    );
  }

  return (
    <div className={`ws-shell${collapsed ? " ws-collapsed" : ""}`}>
      <aside className="ws-rail">
        <div className="ws-brand ws-row ws-spread">
          {brand}
          <button type="button" className="ws-icon" aria-label="收起侧栏" onClick={() => setCollapsed(true)}>
            <PanelLeft />
          </button>
        </div>
        {sidebar(() => {})}
      </aside>
      {mobile && (
        <Dialog title={brand} variant="navigation" onClose={() => setMobile(false)}>
          {sidebar(() => setMobile(false))}
        </Dialog>
      )}
      <ShellContext.Provider value={{ toggle, logoutFailed }}>
        {children}
      </ShellContext.Provider>
    </div>
  );
}

export function WorkspacePage({ className = "", breadcrumb, actions, footerNote, children }: {
  className?: string;
  breadcrumb: ReactNode;
  actions?: ReactNode;
  footerNote: string;
  children: ReactNode;
}) {
  const { toggle, logoutFailed } = useContext(ShellContext)!;
  return (
    <main className={`ws-main ${className}`}>
      <header className="ws-header ws-row ws-spread">
        <div className="ws-row ws-crumbs">
          <button type="button" className="ws-icon ws-toggle" aria-label="打开侧栏" onClick={toggle}><PanelLeft /></button>
          {breadcrumb}
        </div>
        {actions}
      </header>
      {logoutFailed && <p className="ws-error" role="alert">退出登录失败，请重试。</p>}
      {children}
      <p className="ws-memory">{footerNote}</p>
    </main>
  );
}
