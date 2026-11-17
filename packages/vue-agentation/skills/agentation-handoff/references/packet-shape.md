# Agentation Handoff Packet Shape

Packet mode accepts exactly:

```ts
type HandoffPacket = {
  version: 1
  kind: 'agentation-handoff-packet'
  id: string
  page: {
    pathname: string
    url?: string
    viewport: { width: number; height: number }
  }
  generatedAt: number
  preferences: {
    defaultSectionType: 'development' | 'accessibility' | 'writing' | 'edge-case' | 'question' | 'asset'
    showSpecCard: boolean
    showConnectors: boolean
    includeTextContent: boolean
  }
  notes: HandoffNote[]
}
```

Each note:

```ts
type HandoffNote = {
  id: string
  x: number
  y: number
  element: HandoffElementContext
  additionalElements?: HandoffElementContext[]
  sections: HandoffSection[]
  createdAt: number
  updatedAt?: number
}
```

Each section:

```ts
type HandoffSection = {
  id: string
  type: 'development' | 'accessibility' | 'writing' | 'edge-case' | 'question' | 'asset'
  body: string
  properties: { key: string; value: string }[]
}
```

Each element:

```ts
type HandoffElementContext = {
  elementName: string
  tagName: string
  elementPath: string
  cssSelector: string
  sourceFile?: string
  role?: string
  textContent?: string
  boxModel: {
    computed: {
      width: number
      height: number
      padding: { top: number; right: number; bottom: number; left: number }
      margin: { top: number; right: number; bottom: number; left: number }
      border: { top: number; right: number; bottom: number; left: number }
      borderRadius: string
      display?: string
      gap?: string
      flexDirection?: string
      justifyContent?: string
      alignItems?: string
      fontFamily?: string
      fontSize?: string
      fontWeight?: string
      lineHeight?: string
      color?: string
      backgroundColor?: string
    }
    tailwind: { class: string; cssProperty: string; value: string }[]
    tokens: { class: string; tokenName: string; cssProperty: string }[]
    component?: { name: string; props: Record<string, unknown> }
    allClasses: string[]
  }
}
```

Validation rules:
- Reject packets unless `version === 1`.
- Reject packets unless `kind === "agentation-handoff-packet"`.
- Preserve section bodies verbatim.
- Never include `textContent` in generated docs unless the packet already contains it and the user confirms.
