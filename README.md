# Welcome to your Expo app 👋

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **src/app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **example** directory and create a blank **src/app** directory where you can start developing.

### Other setup steps

- To set up ESLint for linting, run `npx expo lint`, or follow our guide on ["Using ESLint and Prettier"](https://docs.expo.dev/guides/using-eslint/)
- If you'd like to set up unit testing, follow our guide on ["Unit Testing with Jest"](https://docs.expo.dev/develop/unit-testing/)
- Learn more about the TypeScript setup in this template in our guide on ["Using TypeScript"](https://docs.expo.dev/guides/typescript/)

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.

## API environments

Local development uses `.env.development` with `http://localhost:5000`. Production
and preview EAS builds use `https://api.nejadshenas.ir`; these URLs are also set in
`eas.json` so cloud builds use the matching API.

The temporary OTP display is enabled only for development and internal preview
builds. Production builds keep it disabled. Do not distribute preview builds:
the API currently includes the OTP in its login response.

For a physical device, `localhost` points to the device itself. Create an ignored
`.env.development.local` file with your computer's LAN IP and port, for example:

```env
EXPO_PUBLIC_API_URL=http://192.168.1.10:5000
```

The Neshan map uses the MapLibre Web SDK and needs its map key in
`EXPO_PUBLIC_NESHAN_API_KEY`. Set it in
`.env.local` for local builds and in the matching EAS environment for cloud
builds. This client-side key is included in the app bundle, so configure its
allowed origins and usage limits in the Neshan developer panel.

The chat Socket.IO server defaults to the same host on port `5001`. If it runs on
a different host, set `EXPO_PUBLIC_CHAT_URL` to its base URL (for example,
`http://192.168.1.10:5001`).
Production and preview builds connect to `https://chat.nejadshenas.ir`.
For browser clients, the Socket.IO auth guard must also accept the `accessToken`
value from `client.handshake.auth`; browsers cannot set a custom Cookie header.

Restart Expo after changing local environment files. Build with
`npx eas-cli build --profile development` for development or
`npx eas-cli build --profile production` for production.

## Payments

Zarinpal payments are started through the authenticated payments API. The app
opens the returned payment URL and verifies the result with the payment status
API; it does not call the gateway callback itself. Configure the backend
`MOBILE_PAYMENT_RETURN_URL` as `nejadshenas://payment/result` and make sure
`API_PUBLIC_URL` is reachable by Zarinpal. Keep gateway credentials on the
server. The Expo scheme is `nejadshenas`; rebuild the native app after changing
the scheme so the deep link is registered.


# APK برای نصب مستقیم روی گوشی (تست)
eas build --platform android --profile preview

# AAB برای ارسال به Google Play
eas build --platform android --profile production

# Development client (برای تست توسعه)
eas build --platform android --profile development