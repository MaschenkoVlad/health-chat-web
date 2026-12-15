import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import App from '@/app/App.vue'
import { createMockFetch } from '@/features/chat/__tests__/fixtures'

enableAutoUnmount(afterEach)
beforeEach(() => vi.stubGlobal('fetch', createMockFetch()))
afterEach(() => vi.unstubAllGlobals())

describe('Application shell', () => {
  it('renders an empty temporary chat with an editable labeled composer', () => {
    const wrapper = mount(App)

    expect(wrapper.get('h1').text()).toBe('Health & Beauty AI Assistant')
    expect(wrapper.get('section[aria-labelledby="conversation-heading"]').text()).toContain(
      'No messages yet',
    )
    expect(wrapper.get('#conversation-heading').text()).toBe('Conversation')

    const input = wrapper.get('textarea')
    const sendButton = wrapper.get<HTMLButtonElement>('button[type="submit"]')

    expect(wrapper.get('label[for="message"]').attributes('for')).toBe(input.attributes('id'))
    expect(wrapper.get('label[for="message"]').text()).toBe('Message')
    expect(input.element.disabled).toBe(false)
    expect(input.element.value).toBe('')
    expect(sendButton.element.disabled).toBe(true)
    expect(sendButton.text()).toBe('Send')
    expect(input.attributes('aria-describedby')).toContain('character-count')
    expect(wrapper.get('#character-count').text()).toBe('0 / 2000 characters')
    expect(wrapper.text()).toContain('Single-turn AI chat')
    expect(wrapper.get('.reply-status').text()).toContain(
      'Clearing or reloading removes all messages.',
    )
    expect(wrapper.text()).toContain('Not for diagnosis or treatment.')
  })
})
