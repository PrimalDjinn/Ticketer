<script setup lang="ts">
import { Heading } from '@vue-email/heading'
import { Text } from '@vue-email/text'
import EmailLayout from './EmailLayout.vue'
import { heading, paragraph } from './styles'
import type { MailBrand } from './styles'

/** A security notice about the account (no button): e.g. its email address changed. */
defineProps<{ brand: MailBrand; title: string; lines: string[]; footer: string }>()
</script>

<template>
  <EmailLayout :brand="brand" :preview="title">
    <Heading as="h1" :style="heading">{{ title }}</Heading>
    <Text v-for="(line, i) in lines" :key="i" :style="paragraph">{{ line }}</Text>
    <template #footer>{{ footer }}</template>
  </EmailLayout>
</template>
