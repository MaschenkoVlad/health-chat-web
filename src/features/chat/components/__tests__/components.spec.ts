import { afterEach, describe, expect, it } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import ChatInput from '../ChatInput.vue'
import MessageList from '../MessageList.vue'
import MessageBubble from '../MessageBubble.vue'
import ModelSelector from '../ModelSelector.vue'
import { catalog } from '../../__tests__/fixtures'
import type { ChatMessage } from '../../types'

enableAutoUnmount(afterEach)
const inputProps = { modelValue: '', pending: false, disabled: false, maxLength: 2_000 }
const message: ChatMessage = {
  id: 'stable-id',
  turnId: 'turn-id',
  outcome: 'answer',
  status: 'completed',
  role: 'assistant',
  content: '<img src=x> synthetic text',
  createdAt: '2026-01-01T12:00:00Z',
  modelLabel: 'Captured label',
}

describe('Component contracts', () => {
  it('emits draft updates and renders the parent value without a conflicting copy', async () => {
    const wrapper = mount(ChatInput, { props: inputProps })
    await wrapper.get('textarea').setValue('typed text')
    expect(wrapper.emitted('update:modelValue')).toEqual([['typed text']])
    await wrapper.setProps({ modelValue: 'parent reset' })
    expect(wrapper.get('textarea').element.value).toBe('parent reset')
    expect(wrapper.get('#character-count').text()).toBe('12 / 2000 characters')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('submit')).toEqual([[]])
  })

  it.each([
    { pending: true },
    { disabled: true },
    { modelValue: '  ' },
    { modelValue: 'a'.repeat(2_001) },
  ])('does not emit submit when invalid or disabled %#', async (override) => {
    const wrapper = mount(ChatInput, {
      props: { ...inputProps, modelValue: 'example', ...override },
    })
    await wrapper.get('form').trigger('submit')
    await wrapper.get('textarea').trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('submit')).toBeUndefined()
    expect(wrapper.get<HTMLButtonElement>('button[type="submit"]').element.disabled).toBe(true)
    expect(wrapper.get('textarea').element.disabled).toBe(false)
  })

  it('focuses once on mount and does not steal focus on a response', async () => {
    const wrapper = mount(ChatInput, { props: inputProps, attachTo: document.body })
    expect(document.activeElement).toBe(wrapper.get('textarea').element)
    await wrapper.setProps({ modelValue: 'next', pending: true })
    wrapper.get('textarea').element.blur()
    await wrapper.setProps({ pending: false })
    expect(document.activeElement).toBe(document.body)
  })

  it('respects existing focus on initial mount', () => {
    const button = document.createElement('button')
    document.body.append(button)
    button.focus()
    mount(ChatInput, { props: inputProps, attachTo: document.body })
    expect(document.activeElement).toBe(button)
    button.remove()
  })

  it('renders the named empty slot, then read-only messages with safe text', async () => {
    const wrapper = mount(MessageList, {
      props: { messages: [] },
      slots: { empty: '<p>Page-owned empty instruction</p>' },
    })
    expect(wrapper.text()).toContain('Page-owned empty instruction')
    await wrapper.setProps({ messages: [Object.freeze(message)] })
    expect(wrapper.text()).not.toContain('Page-owned empty instruction')
    expect(wrapper.get('.message-content').text()).toBe(message.content)
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.get('time').attributes('datetime')).toBe(message.createdAt)
    expect(wrapper.get('.message-author').text()).toBe('Assistant · Captured label')
  })

  it('updates a bubble from props and supports the empty slot fallback', async () => {
    const wrapper = mount(MessageBubble, { props: { message } })
    await wrapper.setProps({
      message: {
        ...message,
        role: 'user',
        modelId: 'opaque-groq',
        result: { status: 'pending' },
        content: 'new content',
      },
    })
    expect(wrapper.get('.message-author').text()).toBe('You')
    expect(wrapper.get('.message-content').text()).toBe('new content')
    expect(mount(MessageList, { props: { messages: [] } }).text()).toBe('No messages yet')
  })

  it('emits opaque model aliases and follows the selected parent value', async () => {
    const wrapper = mount(ModelSelector, {
      props: { modelValue: 'opaque-groq', options: catalog.models, disabled: false },
    })
    expect(wrapper.get('label').attributes('for')).toBe(wrapper.get('select').attributes('id'))
    expect(wrapper.findAll('option').map((option) => option.text())).toEqual([
      'Groq test label · groq',
      'Gemini test label · gemini',
    ])
    await wrapper.get('select').setValue('opaque-gemini')
    expect(wrapper.emitted('update:modelValue')).toEqual([['opaque-gemini']])
    // Simulate the parent accepting the emitted value before resetting its model.
    await wrapper.setProps({ modelValue: 'opaque-gemini' })
    await wrapper.setProps({ modelValue: 'opaque-groq', disabled: true })
    expect(wrapper.get('select').element.value).toBe('opaque-groq')
    expect(wrapper.get('select').element.disabled).toBe(true)
    await wrapper.setProps({ modelValue: '', options: [], disabled: false })
    expect(wrapper.get('select').element.disabled).toBe(true)
  })
})

describe('Reader scroll position', () => {
  it('follows near the bottom after DOM updates and preserves a deliberate scroll up', async () => {
    const wrapper = mount(MessageList, { props: { messages: [message] } })
    const viewport = wrapper.get<HTMLElement>('.conversation-body')
    Object.defineProperties(viewport.element, {
      scrollHeight: { configurable: true, value: 1000 },
      clientHeight: { configurable: true, value: 400 },
    })
    viewport.element.scrollTop = 590
    await viewport.trigger('scroll')
    await wrapper.setProps({ messages: [{ ...message, content: 'Updated' }] })
    expect(viewport.element.scrollTop).toBe(1000)
    viewport.element.scrollTop = 100
    await viewport.trigger('scroll')
    await wrapper.setProps({ messages: [{ ...message, content: 'More text' }] })
    expect(viewport.element.scrollTop).toBe(100)
    expect(viewport.attributes('tabindex')).toBe('0')
  })
})
