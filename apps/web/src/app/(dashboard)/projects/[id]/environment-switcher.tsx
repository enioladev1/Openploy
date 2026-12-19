"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { HugeiconsIcon } from "@hugeicons/react";
import { Delete02Icon, Edit02Icon, PlusSignIcon } from "@hugeicons/core-free-icons";
import { toast } from "sonner";
import { trpc } from "@/app/providers";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";

export interface EnvironmentOption {
  id: string;
  name: string;
  isDefault: boolean;
  serviceCount: number;
}

interface EnvironmentSwitcherProps {
  projectId: string;
  environments: EnvironmentOption[];
  selectedId: string;
}

type DialogKind = "create" | "rename" | "delete" | null;

function environmentHref(projectId: string, environment: { id: string; isDefault: boolean }) {
  // The default environment is the bare project URL, so existing links keep working.
  return environment.isDefault ? `/projects/${projectId}` : `/projects/${projectId}?env=${environment.id}`;
}

export function EnvironmentSwitcher({ projectId, environments, selectedId }: EnvironmentSwitcherProps) {
  const router = useRouter();
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [name, setName] = useState("");

  const selected = environments.find((e) => e.id === selectedId) ?? environments[0]!;
  const defaultEnvironment = environments.find((e) => e.isDefault) ?? environments[0]!;

  function close() {
    setDialog(null);
    setName("");
  }

  const create = trpc.environments.create.useMutation({
    onSuccess: (created) => {
      toast.success(`Environment "${created.name}" created`);
      close();
      router.push(environmentHref(projectId, created));
      router.refresh();
    },
    onError: (err) => toast.error(err.message),
  });
  const rename = trpc.environments.rename.useMutation({
    onSuccess: () => {
      toast.success("Environment renamed");
      close();
      router.refresh();
    },
    onError: (err) => toast.error(err.message),
  });
  const remove = trpc.environments.delete.useMutation({
    onSuccess: () => {
      toast.success(`Environment "${selected.name}" deleted`);
      close();
      router.push(environmentHref(projectId, defaultEnvironment));
      router.refresh();
    },
    onError: (err) => toast.error(err.message),
  });

  const canDelete = !selected.isDefault && selected.serviceCount === 0;

  return (
    <div className="flex items-center gap-2">
      <Select
        aria-label="Environment"
        selectedKey={selected.id}
        onSelectionChange={(key) => {
          const next = environments.find((e) => e.id === String(key));
          if (next && next.id !== selected.id) router.push(environmentHref(projectId, next));
        }}
        className="w-48"
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {environments.map((environment) => (
            <SelectItem key={environment.id} id={environment.id} textValue={environment.name}>
              {environment.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Button
        variant="outline"
        size="icon"
        aria-label="New environment"
        onPress={() => {
          setName("");
          setDialog("create");
        }}
      >
        <HugeiconsIcon icon={PlusSignIcon} size={16} strokeWidth={2} />
      </Button>
      <Button
        variant="outline"
        size="icon"
        aria-label={`Rename ${selected.name}`}
        onPress={() => {
          setName(selected.name);
          setDialog("rename");
        }}
      >
        <HugeiconsIcon icon={Edit02Icon} size={16} strokeWidth={2} />
      </Button>
      {!selected.isDefault && (
        <Button variant="outline" size="icon" aria-label={`Delete ${selected.name}`} onPress={() => setDialog("delete")}>
          <HugeiconsIcon icon={Delete02Icon} size={16} strokeWidth={2} />
        </Button>
      )}

      {(dialog === "create" || dialog === "rename") && (
        <Dialog isOpen onOpenChange={(open) => !open && close()} className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{dialog === "create" ? "New environment" : "Rename environment"}</DialogTitle>
            {dialog === "create" && (
              <DialogDescription>
                An empty copy of this project: its own services, variables and domains. Nothing is shared with other environments.
              </DialogDescription>
            )}
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (dialog === "create") create.mutate({ projectId, name });
              else rename.mutate({ projectId, environmentId: selected.id, name });
            }}
          >
            <Field>
              <FieldLabel htmlFor="environmentName">Name</FieldLabel>
              <Input
                id="environmentName"
                autoFocus
                value={name}
                maxLength={60}
                placeholder="staging"
                onChange={(e) => setName(e.target.value)}
                required
              />
            </Field>
            <DialogFooter className="mt-6">
              <Button type="button" variant="outline" onPress={close}>
                Cancel
              </Button>
              <Button type="submit" isDisabled={create.isPending || rename.isPending || name.trim().length === 0}>
                {(create.isPending || rename.isPending) && <Spinner className="size-4" />}
                {dialog === "create" ? (create.isPending ? "Creating..." : "Create") : rename.isPending ? "Saving..." : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </Dialog>
      )}

      {dialog === "delete" && (
        <Dialog isOpen onOpenChange={(open) => !open && close()} className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete environment</DialogTitle>
            <DialogDescription>
              {canDelete ? (
                <>
                  Delete <strong>{selected.name}</strong>? It has no services, so nothing else is removed.
                </>
              ) : (
                <>
                  <strong>{selected.name}</strong> still has {selected.serviceCount} service{selected.serviceCount === 1 ? "" : "s"}. Delete{" "}
                  {selected.serviceCount === 1 ? "it" : "them"} first, then delete the environment.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" isDisabled={remove.isPending} onPress={close}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              isDisabled={!canDelete || remove.isPending}
              onPress={() => remove.mutate({ projectId, environmentId: selected.id })}
            >
              {remove.isPending && <Spinner className="size-4" />}
              {remove.isPending ? "Deleting..." : "Delete environment"}
            </Button>
          </DialogFooter>
        </Dialog>
      )}
    </div>
  );
}
