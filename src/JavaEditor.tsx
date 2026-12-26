import { useEffect, useRef } from 'react'
import { EditorView, lineNumbers, highlightActiveLine, keymap, drawSelection } from '@codemirror/view'
import { EditorState } from '@codemirror/state'
import { classHighlighter } from '@lezer/highlight'
import { java } from '@codemirror/lang-java'
import { bracketMatching, syntaxHighlighting, indentOnInput, foldGutter } from '@codemirror/language'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search'

export default function JavaEditor({
  value,
  change,
  locked,
}: {
  value: string
  change: (text: string) => void
  locked: boolean
}) {
  const host = useRef<HTMLDivElement>(null),
    latest = useRef(change)
  latest.current = change
  useEffect(() => {
    const editor = new EditorView({
      parent: host.current!,
      doc: value,
      extensions: [
        EditorState.readOnly.of(locked),
        EditorState.tabSize.of(4),
        lineNumbers(),
        foldGutter(),
        history(),
        drawSelection(),
        highlightActiveLine(),
        bracketMatching(),
        indentOnInput(),
        highlightSelectionMatches(),
        java(),
        syntaxHighlighting(classHighlighter),
        keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap, ...searchKeymap]),
        EditorView.updateListener.of((u) => {
          if (u.docChanged)
            latest.current(u.state.doc.toString().replaceAll('\n', value.includes('\r\n') ? '\r\n' : '\n'))
        }),
      ],
    })
    return () => editor.destroy()
  }, [locked])
  return <div className="autoSource" ref={host} />
}
