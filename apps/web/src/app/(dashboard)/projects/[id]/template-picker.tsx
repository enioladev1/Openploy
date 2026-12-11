"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import {
  GithubIcon,
  GitlabIcon,
  Globe02Icon,
  Layers01Icon,
  Search01Icon,
  SourceCodeIcon,
} from "@hugeicons/core-free-icons";
import type { TemplateCatalogEntry, TemplateId } from "@openploy/shared";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

const ALL_TAGS = "all";

interface TemplatePickerProps {
  templates: TemplateCatalogEntry[] | undefined;
  isLoading: boolean;
  /** The template currently being created, if any - every other Create button is disabled meanwhile. */
  creatingId: TemplateId | null;
  onCreate: (id: TemplateId) => void;
}

export function TemplatePicker({ templates, isLoading, creatingId, onCreate }: TemplatePickerProps) {
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string>(ALL_TAGS);

  const tags = useMemo(() => [...new Set((templates ?? []).flatMap((t) => t.tags))].sort(), [templates]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (templates ?? []).filter((t) => {
      if (tag !== ALL_TAGS && !t.tags.includes(tag)) return false;
      if (!needle) return true;
      return (
        t.name.toLowerCase().includes(needle) ||
        t.description.toLowerCase().includes(needle) ||
        t.tags.some((x) => x.includes(needle))
      );
    });
  }, [templates, query, tag]);

  const isFiltered = query.trim() !== "" || tag !== ALL_TAGS;

  return (
    <div className="flex min-h-0 flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row">
        <InputGroup className="sm:flex-1">
          <InputGroupAddon>
            <HugeiconsIcon icon={Search01Icon} strokeWidth={2} />
          </InputGroupAddon>
          <InputGroupInput
            aria-label="Search templates"
            placeholder="Search templates"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
        </InputGroup>
        <Select
          aria-label="Filter by tag"
          selectedKey={tag}
          onSelectionChange={(key) => setTag(String(key ?? ALL_TAGS))}
          className="w-full sm:w-44"
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem id={ALL_TAGS} textValue="All tags">
              All tags
            </SelectItem>
            {tags.map((t) => (
              <SelectItem key={t} id={t} textValue={t}>
                <span className="capitalize">{t}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="-mx-1 max-h-[min(62vh,38rem)] overflow-y-auto px-1 pb-1">
        {isLoading ? (
          <div className="flex justify-center py-16">
            <Spinner className="size-5" />
          </div>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <p className="text-sm text-muted-foreground">
              {isFiltered ? "No templates match your search." : "No templates available."}
            </p>
            {isFiltered && (
              <Button
                variant="outline"
                size="sm"
                onPress={() => {
                  setQuery("");
                  setTag(ALL_TAGS);
                }}
              >
                Clear filters
              </Button>
            )}
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((tpl) => (
              <li key={tpl.id} className="flex">
                <TemplateCard
                  template={tpl}
                  isCreating={creatingId === tpl.id}
                  isDisabled={creatingId !== null}
                  activeTag={tag}
                  onTagPress={(t) => setTag(t === tag ? ALL_TAGS : t)}
                  onCreate={() => onCreate(tpl.id)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function TemplateCard({
  template,
  isCreating,
  isDisabled,
  activeTag,
  onTagPress,
  onCreate,
}: {
  template: TemplateCatalogEntry;
  isCreating: boolean;
  isDisabled: boolean;
  activeTag: string;
  onTagPress: (tag: string) => void;
  onCreate: () => void;
}) {
  // "v1.2.3" for release numbers; date-based tags (Supabase's 2026.08.03) and "latest" as-is.
  const version = /^\d{1,3}(\.|$)/.test(template.version) ? `v${template.version}` : template.version;

  return (
    <article className="group flex w-full flex-col rounded-xl border bg-card transition-colors hover:border-foreground/20">
      <div className="flex flex-1 gap-3 p-3.5">
        <div className="relative size-10 shrink-0 overflow-hidden rounded-lg bg-muted ring-1 ring-foreground/5">
          {template.logo ? (
            <Image src={template.logo} alt="" fill sizes="40px" className="object-contain p-1" />
          ) : (
            <div className="flex size-full items-center justify-center text-muted-foreground">
              <HugeiconsIcon icon={Layers01Icon} size={18} strokeWidth={1.75} />
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="truncate font-heading text-sm font-medium">{template.name}</h3>
            <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{version}</span>
          </div>
          <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{template.description}</p>
          <div className="mt-auto flex flex-wrap gap-x-2 gap-y-0.5 pt-1.5">
            {template.tags.map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={activeTag === t}
                onClick={() => onTagPress(t)}
                className={cn(
                  "text-[11px] font-medium transition-colors outline-none hover:text-foreground focus-visible:underline",
                  activeTag === t ? "text-foreground underline underline-offset-2" : "text-muted-foreground",
                )}
              >
                #{t}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 border-t px-2 py-1.5">
        <div className="flex items-center">
          {template.links.source && (
            <LinkIcon href={template.links.source} label={`${template.name} source code`} icon={sourceIcon(template.links.source)} />
          )}
          {template.links.website && (
            <LinkIcon href={template.links.website} label={`${template.name} website`} icon={Globe02Icon} />
          )}
        </div>
        <Button size="xs" variant={isCreating ? "default" : "secondary"} onPress={onCreate} isDisabled={isDisabled}>
          {isCreating && <Spinner className="size-3" />}
          {isCreating ? "Creating..." : "Create"}
        </Button>
      </div>
    </article>
  );
}

function sourceIcon(url: string): IconSvgElement {
  if (url.includes("github.com")) return GithubIcon;
  if (url.includes("gitlab.com")) return GitlabIcon;
  return SourceCodeIcon;
}

function LinkIcon({ href, label, icon }: { href: string; label: string; icon: IconSvgElement }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      title={label}
      className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      <HugeiconsIcon icon={icon} size={15} strokeWidth={2} />
    </a>
  );
}
