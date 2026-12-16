export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'react-native') {
    return { url: new URL('./react-native-mock.js', import.meta.url).href, shortCircuit: true };
  }
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    return nextResolve(`${specifier}.ts`, context);
  }
  return nextResolve(specifier, context);
}
