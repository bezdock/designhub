# @bezdock/create-designhub

Set up your own [DesignHub](https://designhub.bezdock.com) review app with Docker, without cloning or forking the repository.

```sh
npx @bezdock/create-designhub
```

It asks for the address people will open, creates a private GitHub App for you through GitHub's own app-creation page, generates the session secret, writes `.env` and `compose.yaml`, and starts the container. You need Docker with Compose and Node 22 or later.

Run `npx @bezdock/create-designhub --help` for the options. The full guide is at [designhub.bezdock.com/docs/self-hosting](https://designhub.bezdock.com/docs/self-hosting).
