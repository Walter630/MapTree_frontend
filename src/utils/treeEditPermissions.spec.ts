import { describe, expect, it } from 'vitest'
import { canEditTreeIdentity } from './treeEditPermissions'

describe('canEditTreeIdentity', () => {
  it('allows a manager to edit the name and species of their own company tree', () => {
    expect(
      canEditTreeIdentity(
        { id: 'manager-1', role: 'MANAGER' },
        { createdById: 'manager-1', source: 'USER' },
      ),
    ).toBe(true)
  })

  it('uses the session ownership flag when the compact tree omits its author id', () => {
    expect(
      canEditTreeIdentity(
        { id: 'manager-1', role: 'MANAGER' },
        { isMine: true, source: 'USER' },
      ),
    ).toBe(true)
  })

  it('does not allow editing another manager’s tree or the shared MapTree base', () => {
    const manager = { id: 'manager-1', role: 'MANAGER' }

    expect(
      canEditTreeIdentity(manager, { createdById: 'manager-2', source: 'USER' }),
    ).toBe(false)
    expect(
      canEditTreeIdentity(manager, { createdById: 'manager-1', source: 'MAPTREE' }),
    ).toBe(false)
  })

  it('allows users to edit their own tree and denies unauthenticated actors', () => {
    expect(
      canEditTreeIdentity(
        { id: 'user-1', role: 'USER' },
        { createdById: 'user-1', source: 'USER' },
      ),
    ).toBe(true)
    expect(
      canEditTreeIdentity(null, { createdById: 'user-1', source: 'USER' }),
    ).toBe(false)
  })
})
