import { describe, expect, it } from 'vitest'
import {
  readTreeRegistrationFormat,
  treeRegistrationFormatKey,
  writeTreeRegistrationFormat,
} from './treeRegistrationFormat'

function fakeStorage() {
  const entries = new Map<string, string>()
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
  }
}

describe('treeRegistrationFormat', () => {
  it('usa Rápido como padrão e isola a escolha por usuário e empresa', () => {
    const storage = fakeStorage()
    expect(readTreeRegistrationFormat('user-1', 'org-1', storage)).toBe('quick')

    writeTreeRegistrationFormat('user-1', 'org-1', 'complete', storage)

    expect(readTreeRegistrationFormat('user-1', 'org-1', storage)).toBe('complete')
    expect(readTreeRegistrationFormat('user-2', 'org-1', storage)).toBe('quick')
    expect(readTreeRegistrationFormat('user-1', 'org-2', storage)).toBe('quick')
  })

  it('codifica identidades no nome da chave e ignora valores desconhecidos', () => {
    const storage = fakeStorage()
    const key = treeRegistrationFormatKey('user:1', 'org/2')
    storage.setItem(key, 'other')

    expect(key).toContain('user%3A1')
    expect(key).toContain('org%2F2')
    expect(readTreeRegistrationFormat('user:1', 'org/2', storage)).toBe('quick')
  })
})
