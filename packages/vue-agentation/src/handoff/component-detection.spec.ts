// @vitest-environment jsdom
// =============================================================================
// Component detection specs — chain resolution + interior-click predicates.
//
// Covers the Phase 4c fixes:
//   1. detectComponentChain reaches the parent component when intermediate
//      plain-DOM children sit between the parent's subTree and a nested
//      component (HDS TreeNode → div → div → TreeNodeContent pattern).
//   2. detectComponentChain still refuses to bleed the parent mapping onto
//      template-internal wrapper divs (HModal-bleed regression).
//   3. detectComponent returns undefined when `element` is interior to a
//      component's template — the breadcrumb's DOM-identity fallback only
//      fires under this contract.
// =============================================================================

import { describe, it, expect, afterEach } from 'vitest'
import { detectComponent, detectComponentChain } from './component-detection'

afterEach(() => {
  while (document.body.firstChild) {
    document.body.removeChild(document.body.firstChild)
  }
})

describe('detectComponentChain — templates with plain-DOM wrappers', () => {
  it('reaches the parent component when intermediate DOM children sit between them', () => {
    // Mirrors HDS TreeNode template shape:
    //   <SlotVNodes>            (pass-through, no element vnode)
    //     <div.row>             (plain-DOM wrapper — must be traversed)
    //       <Component is='div'>(plain-DOM wrapper — must be traversed)
    //         <TreeNodeContent/>(child component — its root joins parent roots)
    //       </Component>
    //     </div>
    //   </SlotVNodes>
    const contentRoot = document.createElement('span')
    document.body.appendChild(contentRoot)

    const contentInstance: any = {
      type: { __name: 'TreeNodeContent' },
      parent: null, // wired below
      vnode: { el: contentRoot, props: {} },
      subTree: { el: contentRoot, children: [], component: null },
      slots: {},
    }

    const innerDiv = document.createElement('div')
    innerDiv.appendChild(contentRoot)
    const rowDiv = document.createElement('div')
    rowDiv.className = 'hui-tree-node'
    rowDiv.appendChild(innerDiv)
    document.body.appendChild(rowDiv)

    const treeNodeSubTree = {
      el: rowDiv,
      children: [
        {
          el: innerDiv,
          children: [
            { component: contentInstance },
          ],
        },
      ],
      component: null,
    }
    const treeInstance: any = {
      type: { __name: 'TreeNode' },
      parent: null,
      vnode: { el: rowDiv, props: { node: { label: 'A' } } },
      subTree: treeNodeSubTree,
      slots: {},
    }
    contentInstance.parent = treeInstance

    ;(rowDiv as any).__vueParentComponent = treeInstance
    ;(innerDiv as any).__vueParentComponent = treeInstance
    ;(contentRoot as any).__vueParentComponent = contentInstance

    const chain = detectComponentChain(contentRoot)
    const names = chain.map((c) => c.name)
    expect(names).toEqual(['TreeNodeContent', 'TreeNode'])
  })

  it('does NOT bleed the parent mapping onto template-internal wrapper divs', () => {
    // Build HModal with three sibling DOM children inside its template — the
    // header band, body wrapper, footer band — and assert that
    // detectComponentChain on an interior body-wrapper div returns []
    // (no claim).
    const modal = document.createElement('div')
    const header = document.createElement('div')
    const body = document.createElement('div')
    const footer = document.createElement('div')
    modal.append(header, body, footer)
    document.body.appendChild(modal)

    const modalInstance: any = {
      type: { __name: 'HModal' },
      parent: null,
      vnode: { el: modal, props: {} },
      subTree: {
        el: modal,
        children: [
          { el: header, children: [] },
          { el: body, children: [] },
          { el: footer, children: [] },
        ],
        component: null,
      },
      slots: {},
    }
    ;(modal as any).__vueParentComponent = modalInstance
    ;(header as any).__vueParentComponent = modalInstance
    ;(body as any).__vueParentComponent = modalInstance
    ;(footer as any).__vueParentComponent = modalInstance

    expect(detectComponentChain(body)).toEqual([])
    expect(detectComponentChain(header)).toEqual([])
    expect(detectComponentChain(footer)).toEqual([])
    // Sanity: the modal's own root still resolves.
    expect(detectComponentChain(modal).map((c) => c.name)).toEqual(['HModal'])
  })
})

describe('detectComponent — interior template clicks', () => {
  it("returns undefined for clicks that are not a component's rendered root", () => {
    const modal = document.createElement('div')
    const interior = document.createElement('p')
    modal.appendChild(interior)
    document.body.appendChild(modal)

    const inst: any = {
      type: { __name: 'HModal' },
      parent: null,
      vnode: { el: modal, props: {} },
      subTree: {
        el: modal,
        children: [{ el: interior, children: [] }],
        component: null,
      },
      slots: {},
    }
    ;(modal as any).__vueParentComponent = inst
    ;(interior as any).__vueParentComponent = inst

    expect(detectComponent(interior)).toBeUndefined()
  })

  it('returns the component for clicks on its rendered root', () => {
    const modal = document.createElement('div')
    document.body.appendChild(modal)

    const inst: any = {
      type: { __name: 'HModal' },
      parent: null,
      vnode: { el: modal, props: { size: 'md' } },
      subTree: { el: modal, children: [], component: null },
      slots: {},
    }
    ;(modal as any).__vueParentComponent = inst

    const result = detectComponent(modal)
    expect(result?.name).toBe('HModal')
  })
})
