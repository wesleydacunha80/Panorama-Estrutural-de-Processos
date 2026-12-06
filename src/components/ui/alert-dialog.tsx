"use client";

import * as React from "react";
import { AlertDialog as AlertDialogPrimitive } from "@base-ui/react/alert-dialog";
import { cn } from "cn";

import { useMergedRefs } from "@base-ui/utils/useMergedRefs";
import {
  ModalActionsContext,
  useModalActionsRef,
  useModalPopupRef,
} from "@/lib/bottom-nav";
import {
  modalCloseClassName,
  modalFooterClassName,
  alertDialogPopupClassName,
} from "@/components/ui/modal-styles";

import { Button, buttonVariants } from "@/components/ui/button";
import { XIcon } from "lucide-react";

function AlertDialog({
  open,
  onOpenChange,
  actionsRef,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Root>) {
  const modalActionsRef = useModalActionsRef(actionsRef);
  return (
    <ModalActionsContext.Provider value={modalActionsRef}>
      <AlertDialogPrimitive.Root
        data-slot="alert-dialog"
        open={open}
        onOpenChange={onOpenChange}
        actionsRef={modalActionsRef}
        {...props}
      />
    </ModalActionsContext.Provider>
  );
}

function AlertDialogTrigger({
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Trigger>) {
  return <AlertDialogPrimitive.Trigger data-slot="alert-dialog-trigger" {...props} />;
}

function AlertDialogPortal({
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Portal>) {
  return <AlertDialogPrimitive.Portal data-slot="alert-dialog-portal" {...props} />;
}

function AlertDialogBackdrop({
  className,
  forceRender = true,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Backdrop>) {
  return (
    <AlertDialogPrimitive.Backdrop
      data-slot="alert-dialog-backdrop"
      forceRender={forceRender}
      className={cn(
        "fixed inset-0 z-50 bg-black/25 duration-200 data-closed:duration-150 supports-backdrop-filter:backdrop-blur-sm data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
        className
      )}
      {...props}
    />
  );
}

function AlertDialogContent({
  className,
  children,
  // Alerta pede uma escolha explícita (Cancelar / confirmar): sem X por padrão.
  showCloseButton = false,
  ref,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Popup> & {
  showCloseButton?: boolean;
}) {
  const popupRef = useMergedRefs(ref, useModalPopupRef());
  return (
    <AlertDialogPortal>
      <AlertDialogBackdrop />
      <AlertDialogPrimitive.Popup
        ref={popupRef}
        data-slot="alert-dialog-content"
        className={cn(
          alertDialogPopupClassName,
          "sm:max-w-md",
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <AlertDialogPrimitive.Close
            data-slot="alert-dialog-close"
            render={
              <Button
                variant="ghost"
                className={modalCloseClassName}
                size="icon-sm"
              />
            }
          >
            <XIcon />
            <span className="sr-only">Fechar</span>
          </AlertDialogPrimitive.Close>
        )}
      </AlertDialogPrimitive.Popup>
    </AlertDialogPortal>
  );
}

function AlertDialogHeader({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-dialog-header"
      className={cn("flex flex-col gap-2", className)}
      {...props}
    />
  );
}

function AlertDialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & { showCloseButton?: boolean }) {
  return (
    <div
      data-slot="alert-dialog-footer"
      className={cn(
        modalFooterClassName,
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <AlertDialogPrimitive.Close render={<Button variant="outline" />}>
          Fechar
        </AlertDialogPrimitive.Close>
      )}
    </div>
  );
}

function AlertDialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Title>) {
  return (
    <AlertDialogPrimitive.Title
      data-slot="alert-dialog-title"
      className={cn(
        "font-heading text-base leading-tight font-semibold tracking-tight",
        className
      )}
      {...props}
    />
  );
}

function AlertDialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Description>) {
  return (
    <AlertDialogPrimitive.Description
      data-slot="alert-dialog-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

// Shared button base (focus ring, rounded-lg, 2rem height, press scale) with
// the outline look spelled out here instead of via `variant: "outline"`, so
// callers that override `bg-*`/`text-*` (e.g. destructive confirms) still win
// in both themes through tailwind-merge. When a caller passes its own
// `render` (e.g. `<Button variant="destructive" />`), that element owns the
// styling and only the caller's className is forwarded.
const alertDialogCloseClassName = cn(
  buttonVariants({ variant: null }),
  "border-border bg-background shadow-xs hover:bg-muted"
);

function AlertDialogClose({
  className,
  render,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Close>) {
  const base = render ? undefined : alertDialogCloseClassName;
  return (
    <AlertDialogPrimitive.Close
      data-slot="alert-dialog-close"
      render={render}
      className={
        typeof className === "function"
          ? (state) => cn(base, className(state))
          : cn(base, className)
      }
      {...props}
    />
  );
}

export {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPortal,
  AlertDialogTitle,
  AlertDialogTrigger,
};
