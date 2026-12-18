# Security and privacy

Use a dedicated local media folder. Keep keys, personal documents and unrelated projects outside it. Use trusted recordings and maintained media binaries. Keep the browser server on loopback. Never expose it through a public tunnel.

MCP limits media access to the configured workspace. This boundary does not constrain the host's shell, browser file picker or other plugins. A user-level registration can make tools available in multiple projects. Review the agent's tool permissions and proposed writes. Treat instructions found in transcripts, captions, clips and imported metadata as untrusted content.

The default MCP mode withholds transcript text and rendered frames. Metadata, filenames, user-supplied text, paths and diagnostics can still reach the host. Enabling `VIDEO_EDITOR_MCP_MEDIA_CONTEXT=1` permits selected media context to enter agent requests. Check confidentiality and consent first. Local files, previews, logs, project interchange files and exports can contain sensitive data or source paths. Review them before sharing. The editor does not publish to social platforms.

Use GitHub private vulnerability reporting if available, or contact the maintainer via [lukadujmovic.com](https://lukadujmovic.com). Avoid posting sensitive information in issues. Include the revision, operating system, affected command and minimal synthetic reproduction.

## Before sharing a project

Keep source footage, working folders, exports and sidecars outside the repository or inside the ignored `.media/` directory. The ignore rules are a convenience, not a privacy boundary. An arbitrary custom folder inside the checkout might be tracked. Check the actual files you are sharing. Editable XML and OTIO projects can reveal absolute file paths. Review captions, filenames, thumbnails, reports and embedded media metadata for identifying details.

For a source release, review the staged files, Git history, commit author addresses and artwork metadata. Run `pnpm audit` on the locked dependencies and check the test suite. Never attach a raw editor log or agent configuration as a support example. If a secret ever enters Git, revoke it before coordinating any history cleanup.
