export const queryKeys = {
  admin: {
    all: ['admin'],
    members: () => [...queryKeys.admin.all, 'members'],
    pendingSignups: () => [...queryKeys.admin.all, 'pending-signups'],
    analytics: () => [...queryKeys.admin.all, 'analytics'],
    rewards: () => [...queryKeys.admin.all, 'rewards'],
    rewardGrants: (id: number) => [...queryKeys.admin.all, 'rewards', id, 'grants'],
  },
  community: {
    all: ['community'],
    posts: () => [...queryKeys.community.all, 'posts'],
    bookmarks: () => [...queryKeys.community.all, 'bookmarks'],
    byAuthor: (studentId) => [...queryKeys.community.all, 'by-author', String(studentId)],
    reputation: (studentId) => [...queryKeys.community.all, 'reputation', String(studentId)],
  },
  members: {
    all: ['members'],
    introductions: () => [...queryKeys.members.all, 'introductions'],
    profile: (profileId) => [...queryKeys.members.all, 'profile', String(profileId)],
    solves: (profileId) => [...queryKeys.members.all, 'solves', String(profileId)],
    rewards: (studentId) => [...queryKeys.members.all, 'rewards', String(studentId)],
  },
  channels: (viewer: string) => ['club-channels', viewer],
  permissions: {
    all: ['permissions'],
    mine: () => [...queryKeys.permissions.all, 'me'],
    matrix: () => [...queryKeys.permissions.all, 'matrix'],
  },
  notices: {
    all: ['notices'],
    list: (viewer = 'guest') => [...queryKeys.notices.all, 'list', viewer],
  },
  sponsors: {
    all: ['sponsors'],
    // The list differs per viewer (members see names, guests see placeholders), so the viewer is part of the key.
    list: (viewer: string) => [...queryKeys.sponsors.all, 'list', viewer],
    page: () => [...queryKeys.sponsors.all, 'page'],
  },
}
