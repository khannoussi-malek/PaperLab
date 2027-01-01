import { Bot, BookOpen, GlassWater, Mic, MonitorCog, Plug, Search, Sparkles, UserRound, type LucideIcon } from 'lucide-react'
import { AppShell } from '@/layout/AppShell'
import { railItem } from '@/components/nav'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { connectClaudeHref, settingsSectionHref, useRoute, type SettingsSection } from '@/router/route'
import { DesktopSettings } from '@/features/settings/DesktopSettings'
import { EmbeddingSettings } from '@/features/settings/EmbeddingSettings'
import { GlassSettings } from '@/features/settings/GlassSettings'
import { useDesktop } from '@/features/settings/desktop'
import { ModelsSettings } from '@/features/settings/ModelsSettings'
import { SkillsSettings } from '@/features/settings/SkillsSettings'
import { PaperSourcesSettings } from '@/features/settings/PaperSourcesSettings'
import { VoiceSettings } from '@/features/settings/VoiceSettings'
import { ProfileSettings } from '@/features/profile/ProfileSettings'

type Section = { id: SettingsSection; label: string; icon: LucideIcon }

const SECTIONS: Section[] = [
  { id: 'models', label: 'Model connections', icon: Bot },
  { id: 'skills', label: 'Skills', icon: Sparkles },
  { id: 'sources', label: 'Paper sources', icon: BookOpen },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'glass', label: 'Glass', icon: GlassWater },
  { id: 'voice', label: 'Voice', icon: Mic },
  { id: 'profile', label: 'Profile', icon: UserRound },
  { id: 'desktop', label: 'Desktop app', icon: MonitorCog },
  { id: 'claude', label: 'Connect Claude', icon: Plug },
]

function ConnectClaudeSection() {
  return (
    <section aria-labelledby="connect-claude-heading" className="flex flex-col gap-3">
      <h2 id="connect-claude-heading" className="font-heading text-xl font-semibold">
        Connect Claude
      </h2>
      <p className="text-sm text-muted-foreground">
        Let Claude Desktop, Claude Code or another MCP client search your library and save notes.
      </p>
      <div>
        <Button variant="outline" asChild>
          <a href={connectClaudeHref}>
            <Plug aria-hidden />
            Open Connect Claude
          </a>
        </Button>
      </div>
    </section>
  )
}

/** `#/settings/<section>`: one section at a time, chosen from the list beside it, as a desktop app's settings do. */
export function SettingsPage() {
  const route = useRoute()
  const desktop = useDesktop()
  // The desktop section exists only inside the app, so it is not offered in a browser either.
  const sections = SECTIONS.filter((section) => section.id !== 'desktop' || desktop !== null)
  const asked = route.name === 'settings' ? route.section : 'models'
  const current = sections.some((section) => section.id === asked) ? asked : 'models'

  return (
    <AppShell title="Settings">
      <div className="flex flex-col gap-6 sm:flex-row sm:gap-8">
        <nav aria-label="Settings sections" className="shrink-0 self-start sm:sticky sm:top-6 sm:w-56">
          <ul className="flex flex-col gap-1">
            {sections.map(({ id, label, icon: Icon }) => (
              <li key={id}>
                <a
                  href={settingsSectionHref(id)}
                  aria-current={id === current ? 'page' : undefined}
                  className={railItem(id === current)}
                >
                  <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">{label}</span>
                </a>
              </li>
            ))}
          </ul>
          {/* Opens in the system browser: the desktop app hands every new-window http(s) link to it. */}
          <p className="mt-4 px-3 text-xs text-muted-foreground">
            Finding PaperLab useful?{' '}
            <a
              href="https://github.com/khannoussi-malek/PaperLab"
              target="_blank"
              rel="noreferrer"
              aria-label="Star PaperLab on GitHub"
              className="underline underline-offset-2 hover:text-foreground"
            >
              ⭐ Star it
            </a>{' '}
            ·{' '}
            <a
              href="https://www.linkedin.com/company/os-paperlab"
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-2 hover:text-foreground"
            >
              Follow on LinkedIn
            </a>
          </p>
        </nav>
        {/* Settings is prose and forms: a reading-width column, as macOS System Settings and Zotero's own do. */}
        {/* Glass is the one exception: its sliders sit beside a live preview, which needs the room. */}
        <div className={cn('flex flex-1 flex-col gap-8', current === 'glass' ? 'max-w-6xl' : 'max-w-3xl')}>
          {current === 'models' && <ModelsSettings />}
          {current === 'skills' && <SkillsSettings />}
          {current === 'sources' && <PaperSourcesSettings />}
          {current === 'search' && <EmbeddingSettings />}
          {current === 'glass' && <GlassSettings />}
          {current === 'voice' && <VoiceSettings />}
          {current === 'profile' && <ProfileSettings />}
          {current === 'desktop' && <DesktopSettings />}
          {current === 'claude' && <ConnectClaudeSection />}
        </div>
      </div>
    </AppShell>
  )
}
