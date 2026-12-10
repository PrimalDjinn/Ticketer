<script setup lang="ts">
import { Button } from '@vue-email/button'
import { Heading } from '@vue-email/heading'
import { Link } from '@vue-email/link'
import { Text } from '@vue-email/text'
import EmailLayout from './EmailLayout.vue'
import { button, fallbackLink, heading, paragraph, small } from './styles'
import type { MailBrand } from './styles'

defineProps<{ brand: MailBrand; link: string; hours: number }>()
</script>

<template>
  <EmailLayout :brand="brand" :preview="`Confirm your new ${brand.name} email address`">
    <Heading as="h1" :style="heading">Confirm your new email address</Heading>
    <Text :style="paragraph">Someone asked to use this address for their {{ brand.name }} account. The change happens when you open the link below, which works for {{ hours }} hours.</Text>
    <Button :href="link" :style="{ ...button, backgroundColor: brand.color }">Confirm this address</Button>
    <Text class="html-only" :style="small">If the button doesn't work, open this link: <Link :href="link" :style="{ ...fallbackLink, color: brand.color }">{{ link }}</Link></Text>
    <template #footer>If this wasn't you, ignore this email; nothing changes.</template>
  </EmailLayout>
</template>
