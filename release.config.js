// Branch de milestone em andamento: publica X.Y.Z-rc.N (também listada no release.yml).
const RC_BRANCH = 'feat/microkernel-plugins';

// A RC não commita versão nem CHANGELOG na branch: evita conflito ao sincronizar com a main.
const isCandidate = process.env.GITHUB_REF_NAME === RC_BRANCH;

const npm = (pkgRoot) => ['@semantic-release/npm', { pkgRoot, npmPublish: true }];

export default {
  branches: ['main', { name: RC_BRANCH, prerelease: 'rc', channel: 'rc' }],
  tagFormat: 'v${version}',
  plugins: [
    'semantic-release-gitmoji',
    !isCandidate && ['@semantic-release/changelog', { changelogFile: 'CHANGELOG.md' }],
    ['@semantic-release/npm', { npmPublish: false }],
    npm('packages/shared'),
    npm('packages/plugin-sdk'),
    npm('packages/web-sdk'),
    npm('apps/api'),
    !isCandidate && [
      '@semantic-release/git',
      {
        assets: [
          'CHANGELOG.md',
          'package.json',
          'packages/shared/package.json',
          'packages/plugin-sdk/package.json',
          'packages/web-sdk/package.json',
          'apps/api/package.json',
          'package-lock.json',
        ],
        message: '🔖 chore(release): ${nextRelease.version} [skip ci]\n\n${nextRelease.notes}',
      },
    ],
    '@semantic-release/github',
  ].filter(Boolean),
};
