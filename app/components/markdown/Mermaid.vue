<script setup lang="ts">
const props = defineProps<{ code: string }>()
const image = ref('')
const failed = ref(false)
const colorMode = useColorMode()
let revision = 0

function releaseImage() {
  if (image.value) URL.revokeObjectURL(image.value)
  image.value = ''
}

onMounted(() => {
  watch([() => props.code, () => colorMode.value], async ([code, mode]) => {
    const current = ++revision
    releaseImage()
    failed.value = false
    try {
      if (code.length > 50_000) throw new Error('Diagram too large')
      const { default: mermaid } = await import('mermaid')
      if (current !== revision) return
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        suppressErrorRendering: true,
        maxTextSize: 50_000,
        maxEdges: 500,
        theme: mode === 'dark' ? 'dark' : 'default',
        htmlLabels: false,
        secure: ['securityLevel', 'startOnLoad', 'maxTextSize', 'maxEdges', 'suppressErrorRendering', 'htmlLabels'],
      })
      const { svg } = await mermaid.render(`mermaid-${crypto.randomUUID()}`, code)
      if (current !== revision) return
      image.value = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    } catch {
      if (current === revision) failed.value = true
    }
  }, { immediate: true })
})

onBeforeUnmount(() => {
  revision++
  releaseImage()
})
</script>

<template>
  <figure class="my-4 rounded-lg border border-default p-4">
    <div v-if="image" class="overflow-x-auto">
      <img :src="image" alt="Mermaid diagram; source available below" class="mx-auto max-w-none" />
    </div>
    <p v-if="failed" role="status" class="text-sm text-muted">Unable to render this diagram. Check the Mermaid source below.</p>
    <details :open="!image" class="mt-2">
      <summary class="cursor-pointer text-sm text-muted">Mermaid source</summary>
      <pre class="overflow-x-auto p-3 text-sm"><code>{{ code }}</code></pre>
    </details>
  </figure>
</template>
