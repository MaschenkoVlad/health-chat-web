import { afterEach, describe, expect, it } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import MessageBubble from '../MessageBubble.vue'
import { completedPair } from '../../__tests__/fixtures'

enableAutoUnmount(afterEach)
const assistant = (content: string) => {
  const message = completedPair('markdown', 'answer', 'Question', content)[1]
  if (message.role !== 'assistant') throw new Error('Expected assistant fixture')
  return message
}

describe('Markdown trust boundary', () => {
  it.each([
    '<script>alert(1)</script>',
    '<img src="https://example.com/track" onerror="alert(1)">',
    '<svg onload="alert(1)"><a href="javascript:alert(1)">x</a></svg>',
    '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
    '[x](javascript:alert%281%29)',
    '[x](data:text/html;base64,PHNjcmlwdD4=)',
    '[x](jav&#x61;script:alert%281%29)',
    '[x](vbscript:msgbox%281%29)',
    '[x](//example.com)',
    '[x](/relative)',
    '[x](mailto:test@example.com)',
    '![tracking image](https://example.com/track.png)',
    '<a href="https://example.com" onclick="alert(1)">raw HTML</a>',
  ])('keeps untrusted content inert %#', (content) => {
    const wrapper = mount(MessageBubble, { props: { message: assistant(content) } })
    expect(
      wrapper.find('script, img, svg, iframe, a, [onerror], [onclick], [onload]').exists(),
    ).toBe(false)
  })
  it('renders safe HTTPS links with rel and target, normal formatting and fenced code', () => {
    const wrapper = mount(MessageBubble, {
      props: {
        message: assistant(
          '**Bold** [safe](https://example.com "Title")\n\n```html\n<img src=x onerror=alert(1)>\n```',
        ),
      },
    })
    expect(wrapper.get('strong').text()).toBe('Bold')
    expect(wrapper.get('a').attributes()).toMatchObject({
      href: 'https://example.com',
      rel: 'noopener noreferrer',
      target: '_blank',
      title: 'Title',
    })
    expect(wrapper.get('pre code').text()).toBe('<img src=x onerror=alert(1)>')
    expect(wrapper.find('img').exists()).toBe(false)
  })
  it('renders user Markdown and HTML literally', () => {
    const content = '**bold** <img onerror=alert(1)> [link](https://example.com)'
    const message = completedPair('user', 'answer', content)[0]
    const wrapper = mount(MessageBubble, { props: { message } })
    expect(wrapper.get('.message-content').element.textContent).toBe(content)
    expect(wrapper.find('strong, img, a').exists()).toBe(false)
  })
  it('tolerates partial Markdown and preserves exact final text in props', async () => {
    const message = {
      ...assistant('```html\n<img'),
      status: 'delivering' as const,
      outcome: undefined,
    }
    const wrapper = mount(MessageBubble, { props: { message } })
    expect(wrapper.get('code').text()).toBe('<img')
    expect(wrapper.get('.delivery-label').text()).toContain('Delivering')
    const final = '```html\n<img src=x>\n```\n\n**Done**'
    await wrapper.setProps({ message: assistant(final) })
    expect(wrapper.get('strong').text()).toBe('Done')
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.props('message').content).toBe(final)
    await wrapper.setProps({ message: { ...message, status: 'cancelled' } })
    expect(wrapper.get('.delivery-label').text()).toContain('Incomplete')
  })
})
