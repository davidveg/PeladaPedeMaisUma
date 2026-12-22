"use client";

import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { careerSeasonProgress } from "../../lib/career";
import { BrandIdentity, useInstanceBranding } from "../InstanceBranding";
import { NotificationBell } from "./NotificationBell";
import { ColorSchemeToggle } from "./ColorSchemeToggle";
import { NavigationIcon, type NavigationIconName } from "./NavigationIcon";

type SiteSection = "home" | "overview" | "players" | "statistics" | "hall" | "separations" | "matches" | "finance" | "notifications" | "account" | "admin";

function navigateWithDocument(event: MouseEvent<HTMLAnchorElement>, href: string) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  window.location.assign(href);
}

export function SiteHeader({
  active,
}: {
  active?: SiteSection;
  isAdmin?: boolean;
}) {
  const { config, season } = useInstanceBranding();
  const [viewerEmail, setViewerEmail] = useState("");
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const navigation = useRef<HTMLElement>(null);
  const activeLink = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const menu = navigation.current;
    const item = activeLink.current;
    if (!menu || !item || window.innerWidth > 900) return;

    // Centraliza somente o eixo horizontal para não esconder o início das
    // páginas sob o cabeçalho fixo.
    menu.scrollLeft = Math.max(0, item.offsetLeft - (menu.clientWidth - item.offsetWidth) / 2);
  }, [active]);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/member-auth", { cache: "no-store", headers: { accept: "application/json" }, signal: controller.signal })
      .then(response => response.json())
      .then(payload => setViewerEmail(String(payload.member?.email || "")))
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  useEffect(() => {
    let active = true;
    const refreshUnread = async () => {
      try {
        const response = await fetch("/api/notifications?pageSize=10", { cache: "no-store" });
        if (!response.ok) return;
        const payload = await response.json();
        if (active) setUnreadNotifications(Math.max(0, Number(payload.unread) || 0));
      } catch {
        // Sem sessão, o sino continua disponível sem contador.
      }
    };
    void refreshUnread();
    const timer = window.setInterval(refreshUnread, 60000);
    window.addEventListener("focus", refreshUnread);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshUnread);
    };
  }, []);
  const currentSection = active === "separations" ? "matches" : active === "home" ? "overview" : active;
  const viewerInitials = useMemo(() => {
    if (!viewerEmail) return "P+";
    const name = viewerEmail.split("@")[0].split(/[._-]+/).filter(Boolean);
    return (name.length > 1 ? `${name[0][0]}${name.at(-1)?.[0] || ""}` : name[0]?.slice(0, 2) || "P+").toUpperCase();
  }, [viewerEmail]);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const updateClock = () => setNow(new Date());
    const timer = window.setInterval(updateClock, 60_000);
    window.addEventListener("focus", updateClock);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", updateClock);
    };
  }, []);
  const seasonProgress = season ? careerSeasonProgress(season, now, config.timezone || "America/Sao_Paulo") : null;
  const navigationIcons: Partial<Record<SiteSection, NavigationIconName>> = { overview: "dashboard", matches: "calendar", players: "players", statistics: "statistics", hall: "career", finance: "finance", account: "account", admin: "settings" };
  const link = (section: SiteSection, href: string, label: string) => (
    <a ref={currentSection === section ? activeLink : undefined} className={currentSection === section ? "active" : undefined} aria-current={currentSection === section ? "page" : undefined} href={href} onClick={(event) => navigateWithDocument(event, href)}>
      <span className="site-nav-icon" aria-hidden="true"><NavigationIcon name={navigationIcons[section] || "dashboard"}/></span><span>{label}</span>
    </a>
  );

  return (
    <header className="site-header">
      <aside className="site-sidebar">
        <a href="/visao-geral" className="brand" onClick={(event) => navigateWithDocument(event, "/visao-geral")}>
          <BrandIdentity/>
        </a>
        <nav ref={navigation} aria-label="Navegação principal">
          <span className="site-nav-group">GESTÃO</span>
          {link("overview", "/visao-geral", "Visão geral")}
          {link("matches", "/partidas", "Partidas")}
          {link("players", "/jogadores", "Jogadores")}
          {link("statistics", "/estatisticas", "Estatísticas")}
          {link("hall", "/hall-da-fama", "Hall da Fama")}
          <span className="site-nav-group">OPERAÇÃO</span>
          {config.financeEnabled && link("finance", "/financeiro", "Financeiro")}
          {link("account", "/conta", "Minha conta")}
          {link("admin", "/admin", "Painel Administrativo")}
        </nav>
        {season && seasonProgress && <div className="site-season-card">
          <small>TEMPORADA {season.seasonNumber}{seasonProgress.seasonYear && ` (${seasonProgress.seasonYear})`}</small>
          <strong>Mês {seasonProgress.currentMonth} de {seasonProgress.totalMonths}</strong>
          <div className="site-season-progress" role="progressbar" aria-label="Andamento da temporada" aria-valuemin={0} aria-valuemax={seasonProgress.totalMonths} aria-valuenow={seasonProgress.currentMonth} aria-valuetext={`Mês ${seasonProgress.currentMonth} de ${seasonProgress.totalMonths}`}>
            <span style={{ width: `${seasonProgress.percentage}%` }}/>
          </div>
        </div>}
      </aside>
      <div className="site-topbar">
        <div><small>Centro de gestão</small><strong>{config.siteName}</strong></div>
        <div className="site-topbar-actions">
          <ColorSchemeToggle/>
          <NotificationBell unread={unreadNotifications} onClick={(event) => navigateWithDocument(event, "/notificacoes")}/>
          <a className="site-viewer" href="/conta" aria-label="Abrir minha conta" onClick={(event) => navigateWithDocument(event, "/conta")}>{viewerInitials}</a>
        </div>
      </div>
    </header>
  );
}
