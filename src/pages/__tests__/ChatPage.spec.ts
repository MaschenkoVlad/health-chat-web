import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import ChatPage from '@/pages/ChatPage.vue'
import * as mockReply from '@/features/chat/mocks/mock-reply'

enableAutoUnmount(afterEach)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-01-01T12:00:00Z'))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('Guest mock chat', () => {
  it.each(['', ' \n\t ', 'a'.repeat(2_001), ` ${'a'.repeat(2_000)}`])(
    'rejects invalid draft %# without clearing it',
    async (draft) => {
      const wrapper = mount(ChatPage)
      const input = wrapper.get('textarea')
      await input.setValue(draft)

      expect(wrapper.get<HTMLButtonElement>('button[type="submit"]').element.disabled).toBe(true)
      await wrapper.get('form').trigger('submit')
      expect(wrapper.findAll('li')).toHaveLength(0)
      expect(input.element.value).toBe(draft)
      expect(wrapper.get('#character-count').text()).toBe(`${draft.length} / 2000 characters`)
      expect(input.attributes('aria-invalid')).toBe(String(draft.length > 2_000))
      expect(wrapper.get('#length-error').text()).toBe(
        draft.length > 2_000 ? 'Message is too long. Use at most 2,000 characters.' : '',
      )
      expect(vi.getTimerCount()).toBe(0)
    },
  )

  it('accepts exactly 2,000 characters', async () => {
    const wrapper = mount(ChatPage)
    await wrapper.get('textarea').setValue('a'.repeat(2_000))
    expect(wrapper.get<HTMLButtonElement>('button[type="submit"]').element.disabled).toBe(false)
    await wrapper.get('form').trigger('submit')
    expect(wrapper.get('.message-content').text()).toHaveLength(2_000)
  })

  it('accepts trimmed text immediately and appends one delayed reply in order', async () => {
    const wrapper = mount(ChatPage)
    await wrapper.get('textarea').setValue('  sleep \n ')
    await wrapper.get('form').trigger('submit')

    expect(wrapper.find('.conversation-empty').exists()).toBe(false)
    expect(wrapper.findAll('.message-content').map((message) => message.text())).toEqual(['sleep'])
    expect(wrapper.get('textarea').element.value).toBe('')
    expect(wrapper.get('time').attributes('datetime')).toBe('2026-01-01T12:00:00.000Z')
    expect(wrapper.get('[role="status"]').text()).toBe('Preparing a simulated reply…')

    await vi.advanceTimersByTimeAsync(mockReply.MOCK_REPLY_DELAY_MS - 1)
    expect(wrapper.findAll('li')).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(wrapper.findAll('.message-author').map((author) => author.text())).toEqual([
      'You',
      'Assistant · Simulated',
    ])
    expect(wrapper.findAll('.message-content').map((message) => message.text())).toEqual([
      'sleep',
      'Demo sleep entry: Alex added “read a book” to a fictional evening checklist.',
    ])
    expect(wrapper.get('[role="status"]').text()).not.toContain('Preparing')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('submits with Enter, prevents a newline, and ignores held-key repeats', async () => {
    const wrapper = mount(ChatPage)
    const input = wrapper.get('textarea')
    await input.setValue('sleep')
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    input.element.dispatchEvent(enter)
    await flushPromises()
    expect(enter.defaultPrevented).toBe(true)
    expect(wrapper.findAll('li')).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(mockReply.MOCK_REPLY_DELAY_MS)
    await input.setValue('skincare')
    await input.trigger('keydown', { key: 'Enter', repeat: true })
    expect(wrapper.findAll('li')).toHaveLength(2)
    expect(input.element.value).toBe('skincare')
  })

  it.each([{ shiftKey: true }, { isComposing: true }, { keyCode: 229 }])(
    'preserves native Enter behavior for %j',
    async (options) => {
      const wrapper = mount(ChatPage)
      const input = wrapper.get('textarea')
      await input.setValue('sleep')
      const enter = new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
        ...options,
      })
      input.element.dispatchEvent(enter)
      await flushPromises()
      expect(enter.defaultPrevented).toBe(false)
      expect(wrapper.findAll('li')).toHaveLength(0)
      expect(input.element.value).toBe('sleep')
    },
  )

  it('blocks form submission throughout IME composition and allows it afterward', async () => {
    const wrapper = mount(ChatPage)
    const input = wrapper.get('textarea')
    await input.setValue('sleep')
    await input.trigger('compositionstart')
    await input.trigger('keydown', { key: 'Enter' })
    await wrapper.get('form').trigger('submit')
    expect(wrapper.get<HTMLButtonElement>('button[type="submit"]').element.disabled).toBe(true)
    expect(wrapper.findAll('li')).toHaveLength(0)
    await input.trigger('compositionend')
    expect(wrapper.get<HTMLButtonElement>('button[type="submit"]').element.disabled).toBe(false)
    await wrapper.get('form').trigger('submit')
    expect(wrapper.findAll('li')).toHaveLength(1)
  })

  it('blocks duplicate submissions while allowing the next draft to be edited', async () => {
    const wrapper = mount(ChatPage)
    await wrapper.get('textarea').setValue('sleep')
    await wrapper.get('form').trigger('submit')
    await wrapper.get('textarea').setValue('skincare')
    await wrapper.get('form').trigger('submit')
    await wrapper.get('textarea').trigger('keydown', { key: 'Enter' })
    expect(wrapper.get<HTMLButtonElement>('button[type="submit"]').element.disabled).toBe(true)
    expect(wrapper.findAll('li')).toHaveLength(1)
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(mockReply.MOCK_REPLY_DELAY_MS)
    expect(wrapper.findAll('li')).toHaveLength(2)
    expect(wrapper.get('textarea').element.value).toBe('skincare')
    expect(wrapper.get<HTMLButtonElement>('button[type="submit"]').element.disabled).toBe(false)
  })

  it('keeps accepted history on failure, does not retry, and recovers on a new submission', async () => {
    const wrapper = mount(ChatPage)
    await wrapper.get('textarea').setValue('sleep')
    await wrapper.get('form').trigger('submit')
    await vi.advanceTimersByTimeAsync(mockReply.MOCK_REPLY_DELAY_MS)
    await wrapper.get('textarea').setValue(mockReply.MOCK_ERROR_COMMAND)
    await wrapper.get('form').trigger('submit')
    await vi.advanceTimersByTimeAsync(mockReply.MOCK_REPLY_DELAY_MS)

    expect(wrapper.get('[role="status"]').text()).toContain('The simulated reply failed')
    expect(wrapper.findAll('li')).toHaveLength(3)
    expect(wrapper.findAll('.message-content')[0]?.text()).toBe('sleep')
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(wrapper.findAll('li')).toHaveLength(3)

    await wrapper.get('textarea').setValue('skincare')
    expect(wrapper.get<HTMLButtonElement>('button[type="submit"]').element.disabled).toBe(false)
    await wrapper.get('form').trigger('submit')
    expect(wrapper.get('[role="status"]').text()).toBe('Preparing a simulated reply…')
    await vi.advanceTimersByTimeAsync(mockReply.MOCK_REPLY_DELAY_MS)
    expect(wrapper.findAll('li')).toHaveLength(5)
    expect(wrapper.findAll('.message-content')[4]?.text()).toContain('Demo skincare entry')
    expect(wrapper.get('[role="status"]').text()).not.toContain('failed')
  })

  it('renders both user and assistant HTML-like strings as text', async () => {
    const content = '<img src=x onerror="alert(1)"><script>alert(2)</script>'
    vi.spyOn(mockReply, 'requestMockReply').mockResolvedValueOnce(content)
    const wrapper = mount(ChatPage)
    await wrapper.get('textarea').setValue(content)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.findAll('.message-content').map((message) => message.text())).toEqual([
      content,
      content,
    ])
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('script').exists()).toBe(false)
  })

  it('clears messages and the draft, cancels pending work, and accepts a new message', async () => {
    const wrapper = mount(ChatPage)
    await wrapper.get('textarea').setValue('sleep')
    await wrapper.get('form').trigger('submit')
    await wrapper.get('textarea').setValue('unfinished')
    await wrapper.get('button[type="button"]').trigger('click')
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(mockReply.MOCK_REPLY_DELAY_MS)
    expect(wrapper.findAll('li')).toHaveLength(0)
    expect(wrapper.get('textarea').element.value).toBe('')
    expect(wrapper.text()).toContain('No messages yet')
    await wrapper.get('textarea').setValue('skincare')
    await wrapper.get('form').trigger('submit')
    await vi.advanceTimersByTimeAsync(mockReply.MOCK_REPLY_DELAY_MS)
    expect(wrapper.findAll('li')).toHaveLength(2)
  })

  it('clears the recoverable error', async () => {
    const wrapper = mount(ChatPage)
    await wrapper.get('textarea').setValue('/error')
    await wrapper.get('form').trigger('submit')
    await vi.advanceTimersByTimeAsync(mockReply.MOCK_REPLY_DELAY_MS)
    await wrapper.get('button[type="button"]').trigger('click')
    expect(wrapper.get('[role="status"]').text()).not.toContain('failed')
    expect(wrapper.findAll('li')).toHaveLength(0)
  })

  it.each(['resolve', 'reject'] as const)(
    'ignores a stale %s after clearing and starting another reply',
    async (outcome) => {
      vi.spyOn(mockReply, 'requestMockReply').mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            // Deliberately ignore abort to verify the page's stale-completion guard.
            setTimeout(() => {
              if (outcome === 'resolve') resolve('stale reply')
              else reject(new Error('stale failure'))
            }, 100)
          }),
      )
      const wrapper = mount(ChatPage)
      await wrapper.get('textarea').setValue('old')
      await wrapper.get('form').trigger('submit')
      await wrapper.get('button[type="button"]').trigger('click')
      await wrapper.get('textarea').setValue('sleep')
      await wrapper.get('form').trigger('submit')

      await vi.advanceTimersByTimeAsync(100)
      expect(wrapper.findAll('.message-content').map((message) => message.text())).toEqual([
        'sleep',
      ])
      expect(wrapper.get('[role="status"]').text()).toBe('Preparing a simulated reply…')
      await vi.advanceTimersByTimeAsync(mockReply.MOCK_REPLY_DELAY_MS)
      expect(wrapper.findAll('li')).toHaveLength(2)
    },
  )

  it('cancels scheduled work on unmount and starts a fresh chat on remount', async () => {
    const request = vi.spyOn(mockReply, 'requestMockReply')
    const wrapper = mount(ChatPage)
    await wrapper.get('textarea').setValue('sleep')
    await wrapper.get('form').trigger('submit')
    const signal = request.mock.calls[0]?.[1]
    expect(vi.getTimerCount()).toBe(1)
    wrapper.unmount()
    expect(signal?.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(mockReply.MOCK_REPLY_DELAY_MS)
    const fresh = mount(ChatPage)
    expect(fresh.findAll('li')).toHaveLength(0)
    expect(fresh.get('textarea').element.value).toBe('')
    expect(fresh.get('[role="status"]').text()).not.toContain('failed')
  })
})
