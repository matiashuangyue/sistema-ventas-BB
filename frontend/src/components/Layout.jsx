import { useState } from "react";
import Topbar from "./Topbar";
import Sidebar from "./Sidebar";
import styles from "./Layout.module.css";

export default function Layout({
  children,
  user,
  onLogout,
  activeSection,
  menuItems,
  onNavigate,
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className={styles.shell}>
      <Topbar
        onMenuToggle={() => setMenuOpen(true)}
        user={user}
        onLogout={onLogout}
      />

      <Sidebar
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        active={activeSection}
        menuItems={menuItems}
        onNavigate={onNavigate}
      />

      <main className={styles.content}>{children}</main>
    </div>
  );
}
