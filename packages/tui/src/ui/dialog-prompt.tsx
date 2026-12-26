import { TextareaRenderable } from "@opentui/core"
import { Keymap } from "../context/keymap"
import { useTheme } from "../context/theme"
import { DialogButtons, DialogFooter, DialogHeader, DialogLayout, useDialog, type DialogSize } from "./dialog"
import { Show, createEffect, createMemo, createSignal, onCleanup, onMount, type JSX } from "solid-js"
import { Spinner } from "../component/spinner"
import { useConfig, useCursorStyle, useNewDesigns, useVimCursor } from "../config"
import { useRenderer } from "@opentui/solid"
import { useVimEnabled } from "../component/vim"
import {
  createModalInputControls,
  type ModalInputKeyEvent,
  type ModalInputMode,
} from "../component/vim/modal-input-controls"
import { vimCursorStyle } from "../component/vim/cursor-style"

export type DialogPromptAction = {
  title: string
  /** Keymap command id, bound while the prompt input is focused and shown in the footer. */
  command: string
  /** Keymap command title, e.g. for help listings. Defaults to `title`. */
  commandTitle?: string
  onTrigger: (prompt: { setValue: (value: string) => void }) => void
}

export type DialogPromptProps = {
  title: string
  size?: DialogSize
  /** Muted line below the title, under the "new-designs" experiment. */
  subtitle?: string
  description?: () => JSX.Element
  placeholder?: string
  value?: string
  busy?: boolean
  busyText?: string
  actions?: DialogPromptAction[]
  onConfirm?: (value: string) => void
  onCancel?: () => void
}

export function DialogPrompt(props: DialogPromptProps) {
  const dialog = useDialog()
  const renderer = useRenderer()
  const theme = useTheme().surface("dialog")
  const config = useConfig().data
  const keymap = Keymap.use()
  const vimEnabled = useVimEnabled()
  const configuredCursorStyle = useCursorStyle()
  const vimCursor = useVimCursor()
  const newDesigns = useNewDesigns()
  const [textareaTarget, setTextareaTarget] = createSignal<TextareaRenderable>()
  const [inputMode, setInputMode] = createSignal<ModalInputMode>("insert")
  const modalInputEnabled = createMemo(() => vimEnabled() && config.vim_modal_input)
  let textarea: TextareaRenderable

  onCleanup(
    keymap.vim.register(
      () => (modalInputEnabled() ? inputMode() : undefined),
      () => keymap.mode.current() === "modal",
    ),
  )

  const modalInput = createModalInputControls({
    mode: inputMode,
    setMode: setInputMode,
    focus: () => textarea?.focus(),
    text: () => textarea?.plainText ?? "",
    cursor: () => textarea?.cursorOffset ?? 0,
    setCursor: (offset) => {
      if (!textarea || textarea.isDestroyed) return
      textarea.cursorOffset = offset
    },
    setText: (text) => {
      if (!textarea || textarea.isDestroyed) return
      textarea.setText(text)
    },
    langmap: () => config.vim_langmap,
    vimEscapeSequence: () => config.vim_escape_sequence,
  })
  onCleanup(() => modalInput.clearPending())
  onCleanup(
    keymap.intercept("key", ({ event, consume }) => {
      if (event.name !== "escape" || !modalInput.operatorPending() || !textarea?.focused) return
      if (modalInput.handleKey(event)) consume()
    }),
  )
  const cursorStyle = createMemo(() =>
    modalInputEnabled() ? vimCursorStyle(inputMode(), vimCursor()) : configuredCursorStyle(),
  )

  createEffect(() => {
    if (!textarea || textarea.isDestroyed) return
    textarea.cursorStyle = cursorStyle()
  })

  function confirm() {
    if (props.busy) return
    modalInput.clearPending()
    props.onConfirm?.(textarea.plainText)
  }

  const handle = {
    setValue(value: string) {
      textarea.setText(value)
      textarea.gotoLineEnd()
    },
  }

  function triggerAction(action: DialogPromptAction) {
    if (props.busy) return
    modalInput.clearPending()
    action.onTrigger(handle)
  }

  const extraActions = () =>
    (props.actions ?? []).map((action) => ({
      title: action.title,
      command: action.command,
      disabled: props.busy,
      onTrigger: () => triggerAction(action),
    }))

  Keymap.createLayer(() => ({
    mode: "modal",
    target: textareaTarget,
    enabled: textareaTarget() !== undefined && !props.busy,
    // Dialog form semantics must win over the global managed textarea input layer.
    priority: modalInputEnabled() && inputMode() === "insert" ? 2 : 1,
    commands: [
      {
        id: "dialog.prompt.submit",
        title: "Submit dialog prompt",
        group: "Dialog",
        run: confirm,
      },
      ...(modalInputEnabled() && inputMode() === "insert"
        ? [
            {
              bind: "escape",
              title: "Enter normal mode",
              group: "Dialog",
              run: () => modalInput.enterNormal(),
            },
          ]
        : []),
      ...(props.actions ?? []).map((action) => ({
        id: action.command,
        title: action.commandTitle ?? action.title,
        group: "Dialog",
        run: () => triggerAction(action),
      })),
    ],
  }))

  Keymap.createLayer(() => ({
    mode: "modal",
    enabled: props.onCancel !== undefined,
    priority: 1,
    commands: [
      {
        bind: "escape",
        title: "Back",
        group: "Dialog",
        run: () => {
          if (renderer.getSelection()) {
            renderer.clearSelection()
            return
          }
          if (!props.busy) props.onCancel?.()
        },
      },
    ],
  }))

  onMount(() => {
    dialog.setSize(props.size ?? "medium")
    setTimeout(() => {
      if (!textarea || textarea.isDestroyed) return
      if (props.busy) return
      textarea.focus()
    }, 1)
    textarea.gotoLineEnd()
  })

  createEffect(() => {
    if (!textarea || textarea.isDestroyed) return
    const traits = props.busy
      ? {
          suspend: true,
          status: "BUSY",
        }
      : {}
    textarea.traits = traits
    if (props.busy) {
      textarea.blur()
      return
    }
    textarea.focus()
  })

  return (
    <DialogLayout
      header={
        <DialogHeader
          title={props.title}
          description={props.subtitle}
          onClose={() => {
            if (!props.busy) (props.onCancel ?? dialog.clear)()
          }}
        />
      }
      buttons={
        newDesigns() ? (
          <DialogButtons buttons={[{ label: "Submit", run: confirm }]} active={0} hints={extraActions()} />
        ) : undefined
      }
      legacyFooter={
        <Show when={!props.busy} fallback={<text fg={theme.text.muted}>processing…</text>}>
          <DialogFooter
            actions={{
              secondary: [{ title: "submit", command: "dialog.prompt.submit", onTrigger: confirm }, ...extraActions()],
            }}
          />
        </Show>
      }
    >
      <box gap={1}>
        {props.description?.()}
        <textarea
          height={1}
          wrapMode="none"
          ref={(val: TextareaRenderable) => {
            textarea = val
            setTextareaTarget(val)
          }}
          initialValue={props.value}
          placeholder={props.placeholder ?? "Enter text"}
          placeholderColor={theme.text.muted}
          textColor={props.busy ? theme.text.formfield.disabled : theme.text.formfield.base}
          focusedTextColor={props.busy ? theme.text.formfield.disabled : theme.text.formfield.base}
          cursorColor={props.busy ? theme.background.formfield.disabled : theme.text.base}
          cursorStyle={cursorStyle()}
          onKeyDown={(event: ModalInputKeyEvent) => {
            if (modalInputEnabled() && !props.busy) modalInput.handleKey(event)
          }}
        />
        <Show when={props.busy}>
          <Spinner color={theme.text.muted}>{props.busyText ?? "Working…"}</Spinner>
        </Show>
      </box>
    </DialogLayout>
  )
}
