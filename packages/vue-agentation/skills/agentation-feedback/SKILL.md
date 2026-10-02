---
name: agentation-feedback
description: Attach semantic context labels to Agentation production-feedback annotations via useAgentationContext. Use for the preview feedback overlay, prototype annotation context, or reviewer feedback labels.
allowed-tools: Read, Grep, Glob, Edit
---

# Agentation production feedback

This workflow requires `packages/vue-agentation/`. Do not recreate the package in repositories where it is absent.

Preview builds mount a Cloudflare-backed feedback overlay. Prototype pages can attach semantic context to annotations so reviewers see the relevant funnel step or UI state beside the screenshot:

```ts
import { useAgentationContext } from 'vue-agentation'

const context = useAgentationContext()
context.setStep('checkout/shipping')
context.set('cart-modal', 'open')
context.clear('cart-modal')
```

The context registered at annotation time is copied to the annotation as `semanticContext`. Do not modify or interrogate HDS components to derive it; labels come from the prototype owner's code.

Annotation screenshots are stored in D1 and visible to reviewers with the shared role password. Never place customer names, account identifiers, or personal data in semantic context labels.
