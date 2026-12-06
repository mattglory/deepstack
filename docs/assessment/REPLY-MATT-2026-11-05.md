Subject: Re: custodian keys, rehearsal and the 6–8 Nov rotation

Hi Matt,

Thanks for merging #48, #49, #54 and #61, and for the key. I'll make mine as RSA 4096 and send you the public key today. Shall we do the fingerprint call tomorrow (6 Nov)? Before the call I'll check that your attachment matches the fingerprint in your email. Only the read-aloud check counts, though, because the key and the fingerprint came by the same channel.

The plan works for me: one testnet rehearsal, then mainnet 6–8 Nov. One thing to confirm: "real keys" means our real custodian GPG keys only. The rehearsal's hot key should be a fresh testnet key, not anything derived from the exposed phrase.

Before the mainnet rotation, I'd like these done:

1. You approve the A1 design in writing. Replying "approved" to this email is enough.
2. Both custodian keys are verified on the call.
3. We each know where our own secret-key backup is kept. No need to tell each other where, just that it exists.
4. The rehearsal runs end to end: new --testnet → offline decrypt + key-backup-verify → attest → plan → move → switch. Send me the txids.
5. On the day, the agent is stopped with KILL in place, and you send me each txid as before.
6. An answer to the question from my 3 Nov email: does the exposed phrase derive any other account (the SP20XD46 deployer, the agent SP23PF43, a multisig signer, the strategy key, an owner withdraw address)?
7. Ideally the halt key is installed and tested first (#50), so that a second person can stop the agent if anything goes wrong. If we can't fit that in before 8 Nov, it's your call to go ahead without it. I'll write that down as a decision.

On the deploy: you mentioned deploying the latest main to the server. Which commit was it, and did you use deploy/install.sh? Until #62 is merged, that script runs npm install and the test suite as root on the machine that holds the key (finding DSA-03). Could you send me the output of `cat /opt/deepstack/.deployed-commit`, and confirm the agent came back up cleanly? I'd like #62 in before the next deploy. I have a small fix ready for it.

Two smaller things:
- Branch protection is still off. Once you give unixwhisperer write access, CODEOWNERS takes effect and you can turn it on.
- The FlashStack items from my 3 Nov email are still open, most urgently flashstack-sbtc-core.

Thanks,
Hillary
