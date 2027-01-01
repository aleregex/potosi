/**
 * What the app says otherwise on mainnet, where the money is real: only the
 * sentences that speak of the test network, over those of each language.
 */
import type { Locale } from ".";
import type { CopyOver } from "./over";

const TOKENS = { bondName: "USTRY", usdcName: "USDC" };

const es: CopyOver = {
  enter: {
    closing: { title: "Empieza con lo tuyo." },
    network: "Red principal de Stellar. Es dinero real, el tuyo.",
    questions: {
      risk: {
        also: [
          "Desde que debes más del {swap}, otra persona ya puede cambiar sus dólares por parte de tus bonos. No pierdes valor: tu deuda baja lo mismo.",
          "Ese reporte puede seguir contando aunque tu préstamo se recupere.",
          "Tu cuenta te dice qué tan cerca estás y si te reportaron. Potosí no envía avisos.",
          "Quien emite los bonos puede congelarlos o quitarlos.",
          "Los contratos no tienen auditoría: puedes perder lo que pongas.",
        ],
      },
    },
  },
  login: { passkeys: { note: "Crear una abre una cuenta nueva, aparte de la de Google o de tu billetera." } },
  account: { trial: { buyTitle: "De dónde salen los bonos." } },
  adjust: { text: "Los bonos bloqueados respaldan lo que pides." },
  receive: { text: "Comparte esta dirección: los dólares de Potosí que le envíen llegan a tu cuenta. Para recibir USDC o USTRY, tu cuenta tiene que aceptarlos antes.", network: "Solo sirve en la red principal de Stellar." },
  money: {
    ...TOKENS,
    parts: { usdcNote: "Cada USDC se cuenta como un dólar." },
    bond: "el bono del Tesoro que emite Etherfuse",
    usdc: "el dólar de Circle",
    custody: { google: "Pollar guarda la llave de esta cuenta.", passkey: "Pollar guarda la llave de esta cuenta y firma cuando confirmas con tu huella o tu rostro." },
  },
  errors: {
    TotalCapExceeded: "Potosí llegó al máximo de dólares que puede entregar por ahora.",
    NetworkUnavailable: "La red no respondió a tiempo y no se movió nada.",
    SignInUnavailable: "Pollar, el servicio con el que se entra, no responde. Vuelve a intentar en un momento.",
    AccountNotReady: "Esta cuenta todavía no existe en la red principal: necesita XLM de verdad para abrirse. Envíale un poco y vuelve a intentar.",
    FeeNotCovered: "Nadie pagó el costo de la red y esta cuenta no tiene XLM para pagarlo.",
  },
};

const en: CopyOver = {
  enter: {
    closing: { title: "Start with your own." },
    network: "Stellar's main network. This is real money, your own.",
    questions: {
      risk: {
        also: [
          "Once you owe more than {swap}, somebody else can already swap their dollars for some of your bonds. You lose no value: your debt goes down by the same.",
          "That report can go on counting after your loan recovers.",
          "Your account tells you how close you are and whether you were reported. Potosí sends no warnings.",
          "Whoever issues the bonds can freeze them or take them back.",
          "The contracts are unaudited: you can lose what you put in.",
        ],
      },
    },
  },
  login: { passkeys: { note: "Creating one opens a new account, apart from the one of Google or of your wallet." } },
  account: { trial: { buyTitle: "Where bonds come from." } },
  adjust: { text: "Locked bonds back what you borrow." },
  receive: { text: "Share this address: Potosí dollars sent to it arrive in your account. To receive USDC or USTRY, your account has to accept them first.", network: "It only works on Stellar's main network." },
  money: {
    ...TOKENS,
    parts: { usdcNote: "Each USDC is counted as one dollar." },
    bond: "the Treasury bond that Etherfuse issues",
    usdc: "Circle's dollar",
    custody: { google: "Pollar holds the key of this account.", passkey: "Pollar holds the key of this account, and signs when you confirm with your fingerprint or face." },
  },
  errors: {
    TotalCapExceeded: "Potosí reached the most dollars it can hand out for now.",
    NetworkUnavailable: "The network did not answer in time and nothing moved.",
    SignInUnavailable: "Pollar, the service people sign in with, is not answering. Try again in a moment.",
    AccountNotReady: "This account does not exist on the main network yet: it takes real XLM to open it. Send it some and try again.",
    FeeNotCovered: "Nobody paid the network's cost, and this account has no XLM to pay it with.",
  },
};

const pt: CopyOver = {
  enter: {
    closing: { title: "Comece com o que é seu." },
    network: "Rede principal da Stellar. É dinheiro real, o seu.",
    questions: {
      risk: {
        also: [
          "Quando você deve mais de {swap}, outra pessoa já pode trocar os dólares dela por parte dos seus títulos. Você não perde valor: sua dívida cai na mesma medida.",
          "Esse aviso pode continuar valendo mesmo que seu empréstimo se recupere.",
          "Sua conta mostra o quão perto você está e se alguém avisou. O Potosí não envia alertas.",
          "Quem emite os títulos pode congelá-los ou tomá-los de volta.",
          "Os contratos não têm auditoria: você pode perder o que colocar.",
        ],
      },
    },
  },
  login: { passkeys: { note: "Criar uma abre uma conta nova, separada da do Google ou da sua carteira." } },
  account: { trial: { buyTitle: "De onde vêm os títulos." } },
  adjust: { text: "Os títulos bloqueados garantem o que você pede." },
  receive: { text: "Compartilhe este endereço: os dólares do Potosí enviados a ele chegam à sua conta. Para receber USDC ou USTRY, sua conta precisa aceitá-los antes.", network: "Só funciona na rede principal da Stellar." },
  money: {
    ...TOKENS,
    parts: { usdcNote: "Cada USDC conta como um dólar." },
    bond: "o título do Tesouro que a Etherfuse emite",
    usdc: "o dólar da Circle",
    custody: { google: "A Pollar guarda a chave desta conta.", passkey: "A Pollar guarda a chave desta conta e assina quando você confirma com sua digital ou seu rosto." },
  },
  errors: {
    TotalCapExceeded: "O Potosí chegou ao máximo de dólares que pode entregar por enquanto.",
    NetworkUnavailable: "A rede não respondeu a tempo e nada se moveu.",
    SignInUnavailable: "A Pollar, o serviço com que se entra, não está respondendo. Tente de novo em um momento.",
    AccountNotReady: "Esta conta ainda não existe na rede principal: é preciso XLM de verdade para abri-la. Envie um pouco e tente de novo.",
    FeeNotCovered: "Ninguém pagou o custo da rede, e esta conta não tem XLM para pagá-lo.",
  },
};

export const MAINNET_COPY: Record<Locale, CopyOver> = { es, en, pt };
