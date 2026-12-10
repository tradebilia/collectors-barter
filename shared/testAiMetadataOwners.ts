/** Stage-1 explanation-only owners. No score, identity, or valuation predicates. */
export type MetadataOwner = {
  component: string; fieldKey: string; targetAliases: string[]; candidateAliases: string[];
  rowAliases: string[]; label?: string; titleFallback?: boolean;
};
const OWNERS: Record<string, Record<string, MetadataOwner[]>> = {
  "pokemon": {
    "set": [
      {"component": "setName","fieldKey": "setName","targetAliases": ["setName","set","cardSet","series"],"candidateAliases": ["setName","set","cardSet","series"],"rowAliases": ["setName","set","cardSet","series"]},
      {"component": "language","fieldKey": "language","targetAliases": ["language"],"candidateAliases": ["language"],"rowAliases": ["language"]},
      {"component": "setType","fieldKey": "complete","targetAliases": ["setType","complete","setStatus"],"candidateAliases": ["setType","complete","setStatus"],"rowAliases": ["setType","complete","setStatus"]},
      {"component": "cardCount","fieldKey": "numberOfCardsInSet","targetAliases": ["numberOfCardsInSet"],"candidateAliases": ["numberOfCardsInSet","cardCount","numberOfCards"],"rowAliases": ["cardCount","numberOfCardsInSet","numberOfCards"]},
      {"component": "year","fieldKey": "year","targetAliases": ["releaseYear","year"],"candidateAliases": ["releaseYear","year"],"rowAliases": ["year","releaseYear"]},
      {"component": "packaging","fieldKey": "originalPackaging","targetAliases": ["packaging","originalPackaging"],"candidateAliases": ["packaging","originalPackaging"],"rowAliases": ["packaging","originalPackaging"]},
      {"component": "gradingCompany","fieldKey": "gradingCompany","targetAliases": ["certificationCompany","gradingCompany","grader"],"candidateAliases": ["gradingCompany","certificationCompany","grader"],"rowAliases": ["gradingCompany","certificationCompany","grader"]},
      {"component": "grade","fieldKey": "grade","targetAliases": ["grade","numericGrade","professionalGrade","finalGrade"],"candidateAliases": ["grade","numericGrade","professionalGrade","finalGrade"],"rowAliases": ["grade"]},
      {"component": "isGraded","fieldKey": "isGraded","targetAliases": ["isGraded","graded","gradingStatus","gradingState"],"candidateAliases": ["isGraded","graded","gradingStatus","gradingState"],"rowAliases": ["isGraded","graded","gradingStatus","gradingState"]},
    ],
    "single_card": [
      {"component": "cardName","fieldKey": "cardName","targetAliases": ["cardName","pokemonName","name"],"candidateAliases": ["cardName","pokemonName","name","title"],"rowAliases": ["cardName","pokemonName"],"titleFallback": true},
      {"component": "setName","fieldKey": "setName","targetAliases": ["setName","set","cardSet","series"],"candidateAliases": ["setName","set","cardSet","series"],"rowAliases": ["setName","set","cardSet","series"]},
      {"component": "cardNumber","fieldKey": "cardNumber","targetAliases": ["cardNumber","cardNo","number"],"candidateAliases": ["cardNumber","cardNo","number"],"rowAliases": ["cardNumber","cardNo","number"]},
      {"component": "language","fieldKey": "language","targetAliases": ["language"],"candidateAliases": ["language"],"rowAliases": ["language"]},
      {"component": "finish","fieldKey": "finish","targetAliases": ["finish","finishVariant"],"candidateAliases": ["finish","finishVariant"],"rowAliases": ["finish","finishVariant"]},
      {"component": "cardType","fieldKey": "cardType","targetAliases": ["cardType","mechanic","variant"],"candidateAliases": ["cardType","mechanic","variant"],"rowAliases": ["cardType","mechanic","variant"]},
      {"component": "rarity","fieldKey": "rarity","targetAliases": ["rarity"],"candidateAliases": ["rarity"],"rowAliases": ["rarity"]},
      {"component": "editionEra","fieldKey": "editionEra","targetAliases": ["editionEra","edition","era"],"candidateAliases": ["editionEra","edition","era"],"rowAliases": ["editionEra","edition","era"]},
      {"component": "gradingCompany","fieldKey": "gradingCompany","targetAliases": ["certificationCompany","gradingCompany","grader"],"candidateAliases": ["gradingCompany","certificationCompany","grader"],"rowAliases": ["gradingCompany","certificationCompany","grader"]},
      {"component": "grade","fieldKey": "grade","targetAliases": ["grade","numericGrade","professionalGrade","finalGrade"],"candidateAliases": ["grade","numericGrade","professionalGrade","finalGrade"],"rowAliases": ["grade"]},
      {"component": "isGraded","fieldKey": "isGraded","targetAliases": ["isGraded","graded","gradingStatus","gradingState"],"candidateAliases": ["isGraded","graded","gradingStatus","gradingState"],"rowAliases": ["isGraded","graded","gradingStatus","gradingState"]},
    ],
    "unopened_product": [
      {"component": "productName","fieldKey": "productName","targetAliases": ["productName","productTitle","name"],"candidateAliases": ["productName","productTitle","name","title"],"rowAliases": ["productName","productTitle"],"titleFallback": true},
      {"component": "setName","fieldKey": "setName","targetAliases": ["setName","set","cardSet","series"],"candidateAliases": ["setName","set","cardSet","series"],"rowAliases": ["setName","set","cardSet","series"]},
      {"component": "productType","fieldKey": "productType","targetAliases": ["productType"],"candidateAliases": ["productType","productConfiguration","format"],"rowAliases": ["productType","productConfiguration"]},
      {"component": "language","fieldKey": "language","targetAliases": ["language"],"candidateAliases": ["language"],"rowAliases": ["language"]},
      {"component": "year","fieldKey": "releaseYear","targetAliases": ["releaseYear","year"],"candidateAliases": ["releaseYear","year"],"rowAliases": ["year","releaseYear"]},
      {"component": "factorySealed","fieldKey": "factorySealed","targetAliases": ["factorySealed","sealStatus","sealedStatus"],"candidateAliases": ["factorySealed","sealStatus","sealedStatus"],"rowAliases": ["factorySealed","sealStatus","sealedStatus"]},
      {"component": "authentication","fieldKey": "authenticationCompany","targetAliases": ["authenticationCompany","authenticator"],"candidateAliases": ["authenticationCompany","authenticator"],"rowAliases": ["authentication","authenticationCompany","authenticator"]},
      {"component": "fromASealedCase","fieldKey": "fromASealedCase","targetAliases": ["fromASealedCase","fromSealedCase"],"candidateAliases": ["fromASealedCase","fromSealedCase"],"rowAliases": ["fromASealedCase","fromSealedCase"]},
      {"component": "gradingCompany","fieldKey": "gradingCompany","targetAliases": ["certificationCompany","gradingCompany","grader"],"candidateAliases": ["gradingCompany","certificationCompany","grader"],"rowAliases": ["gradingCompany","certificationCompany","grader"]},
      {"component": "grade","fieldKey": "grade","targetAliases": ["grade","numericGrade","professionalGrade","finalGrade"],"candidateAliases": ["grade","numericGrade","professionalGrade","finalGrade"],"rowAliases": ["grade"]},
      {"component": "isGraded","fieldKey": "isGraded","targetAliases": ["isGraded","graded","gradingStatus","gradingState"],"candidateAliases": ["isGraded","graded","gradingStatus","gradingState"],"rowAliases": ["isGraded","graded","gradingStatus","gradingState"]},
    ],
  },
  "video_games": {
    "game": [
      {"component": "gameTitle","fieldKey": "gameTitle","targetAliases": ["gameTitle"],"candidateAliases": ["gameTitle","title"],"rowAliases": ["gameTitle"],"titleFallback": true},
      {"component": "platform","fieldKey": "platform","targetAliases": ["platform"],"candidateAliases": ["platform","consoleName"],"rowAliases": ["platform","consoleName"]},
      {"component": "releaseYear","fieldKey": "releaseYear","targetAliases": ["releaseYear","year"],"candidateAliases": ["releaseYear","year"],"rowAliases": ["releaseYear","year"]},
      {"component": "region","fieldKey": "region","targetAliases": ["region"],"candidateAliases": ["region"],"rowAliases": ["region"]},
      {"component": "edition","fieldKey": "edition","targetAliases": ["edition"],"candidateAliases": ["edition","releaseType"],"rowAliases": ["edition","releaseType"]},
      {"component": "completeInBox","fieldKey": "completeInBox","targetAliases": ["completeInBox"],"candidateAliases": ["completeInBox","complete","isComplete","completeness","sealed","factorySealed","sealedStatus"],"rowAliases": ["completeInBox","complete","isComplete","completeness","sealed","factorySealed","sealedStatus"]},
      {"component": "isGraded","fieldKey": "isGraded","targetAliases": ["isGraded","isGraded","graded"],"candidateAliases": ["isGraded","graded","gradingStatus","gradingState"],"rowAliases": ["isGraded","graded","gradingStatus","gradingState"]},
      {"component": "gradingCompany","fieldKey": "certificationCompany","targetAliases": ["certificationCompany","gradingCompany","grader"],"candidateAliases": ["gradingCompany","certificationCompany","grader"],"rowAliases": ["gradingCompany","certificationCompany","grader"]},
      {"component": "grade","fieldKey": "grade","targetAliases": ["grade","numericGrade"],"candidateAliases": ["grade","numericGrade","gameGrade"],"rowAliases": ["grade","gameGrade"]},
    ],
    "console": [
      {"component": "consoleName","fieldKey": "consoleName","targetAliases": ["consoleName"],"candidateAliases": ["consoleName","platform","title"],"rowAliases": ["consoleName","platform"],"titleFallback": true},
      {"component": "modelNumber","fieldKey": "modelNumber","targetAliases": ["modelNumber"],"candidateAliases": ["modelNumber","model","sku"],"rowAliases": ["modelNumber","model","sku"]},
      {"component": "region","fieldKey": "region","targetAliases": ["region"],"candidateAliases": ["region"],"rowAliases": ["region"]},
      {"component": "workingCondition","fieldKey": "workingCondition","targetAliases": ["workingCondition"],"candidateAliases": ["workingCondition","functionality","tested"],"rowAliases": ["workingCondition","functionality","tested"]},
      {"component": "originalBoxIncluded","fieldKey": "originalBoxIncluded","targetAliases": ["originalBoxIncluded"],"candidateAliases": ["originalBoxIncluded","originalBox","boxIncluded"],"rowAliases": ["originalBoxIncluded","originalBox","boxIncluded"]},
      {"component": "cablesIncluded","fieldKey": "cablesIncluded","targetAliases": ["cablesIncluded"],"candidateAliases": ["cablesIncluded","cables"],"rowAliases": ["cablesIncluded","cables"]},
      {"component": "controllersIncluded","fieldKey": "controllersIncluded","targetAliases": ["controllersIncluded"],"candidateAliases": ["controllersIncluded","controllers"],"rowAliases": ["controllersIncluded","controllers"]},
      {"component": "isGraded","fieldKey": "isGraded","targetAliases": ["isGraded","isGraded","graded"],"candidateAliases": ["isGraded","graded","gradingStatus","gradingState"],"rowAliases": ["isGraded","graded","gradingStatus","gradingState"]},
      {"component": "gradingCompany","fieldKey": "certificationCompany","targetAliases": ["certificationCompany","gradingCompany","grader"],"candidateAliases": ["gradingCompany","certificationCompany","grader"],"rowAliases": ["gradingCompany","certificationCompany","grader"]},
      {"component": "grade","fieldKey": "grade","targetAliases": ["grade","numericGrade"],"candidateAliases": ["grade","numericGrade","gameGrade"],"rowAliases": ["grade","gameGrade"]},
    ],
    "accessory": [
      {"component": "accessoryType","fieldKey": "accessoryType","targetAliases": ["accessoryType"],"candidateAliases": ["accessoryType","type","accessory_type","itemType"],"rowAliases": ["accessoryType","type","accessory_type"]},
      {"component": "accessoryName","fieldKey": "accessoryName","targetAliases": ["accessoryName"],"candidateAliases": ["accessoryName","name","accessory_name","modelName","title"],"rowAliases": ["accessoryName","accessory_name","modelName"]},
      {"component": "compatiblePlatform","fieldKey": "platform","targetAliases": ["platform"],"candidateAliases": ["platform","compatiblePlatform","compatibleSystem","console","system"],"rowAliases": ["compatiblePlatform","platform","compatibleSystem","console","system"]},
      {"component": "manufacturer","fieldKey": "manufacturer","targetAliases": ["manufacturer"],"candidateAliases": ["manufacturer","brand","maker"],"rowAliases": ["manufacturer","brand","maker"]},
      {"component": "workingCondition","fieldKey": "workingCondition","targetAliases": ["workingCondition"],"candidateAliases": ["workingCondition","functionality","tested","working_status"],"rowAliases": ["workingCondition","functionality","tested","working_status"]},
      {"component": "completeInBox","fieldKey": "completeInBox","targetAliases": ["completeInBox","originalPackaging"],"candidateAliases": ["completeInBox","originalPackaging","packaging","packageType","boxIncluded"],"rowAliases": ["completeInBox","originalPackaging","packaging","packageType","boxIncluded"]},
      {"component": "isGraded","fieldKey": "isGraded","targetAliases": ["isGraded","isGraded","graded"],"candidateAliases": ["isGraded","graded","gradingStatus","gradingState"],"rowAliases": ["isGraded","graded","gradingStatus","gradingState"]},
    ],
  },
  "coins": {
    "coin_set": [
      {"component": "setNameSeries","fieldKey": "setName","targetAliases": ["setName","setNameSeries","series","coinSeries","coinType"],"candidateAliases": ["setName","setNameSeries","series","coinSeries","coinType"],"rowAliases": ["setNameSeries","setName","series","coinSeries","coinType"]},
      {"component": "yearDate","fieldKey": "year","targetAliases": ["year","yearDate","issueYear","mintYear"],"candidateAliases": ["year","yearDate","issueYear","mintYear"],"rowAliases": ["yearDate","year","issueYear","mintYear"]},
      {"component": "countryIssuingAuthority","fieldKey": "country","targetAliases": ["country","countryIssuingAuthority","issuingCountry","issuingAuthority"],"candidateAliases": ["country","countryIssuingAuthority","issuingCountry","issuingAuthority"],"rowAliases": ["countryIssuingAuthority","country","issuingCountry","issuingAuthority"]},
      {"component": "setType","fieldKey": "setType","targetAliases": ["setType","setForm","type"],"candidateAliases": ["setType","setForm","type"],"rowAliases": ["setType","setForm","type"]},
      {"component": "numberOfCoins","fieldKey": "numberOfCoins","targetAliases": ["numberOfCoins","numberOfCoinsInSet","coinCount"],"candidateAliases": ["numberOfCoins","numberOfCoinsInSet","coinCount","quantity"],"rowAliases": ["numberOfCoins","numberOfCoinsInSet","coinCount"]},
      {"component": "originalPackagingIncluded","fieldKey": "originalPackagingIncluded","targetAliases": ["originalPackagingIncluded","originalPackaging","packaging"],"candidateAliases": ["originalPackagingIncluded","originalPackaging","packaging"],"rowAliases": ["originalPackagingIncluded","originalPackaging","packaging"]},
    ],
    "paper_money": [
      {"component": "country","fieldKey": "country","targetAliases": ["country","issuingCountry"],"candidateAliases": ["country","issuingCountry"],"rowAliases": ["country","issuingCountry","countryIssuingAuthority"]},
      {"component": "denomination","fieldKey": "denomination","targetAliases": ["denomination","noteDenomination","value"],"candidateAliases": ["denomination","noteDenomination","value"],"rowAliases": ["denomination","noteDenomination"]},
      {"component": "yearDate","fieldKey": "year","targetAliases": ["year","issueYear"],"candidateAliases": ["year","issueYear"],"rowAliases": ["yearDate","year","issueYear"]},
      {"component": "titleSeries","fieldKey": "titleSeries","targetAliases": ["series","noteType","design","subject","title"],"candidateAliases": ["series","noteType","design","subject"],"rowAliases": ["titleSeries","series"],"titleFallback": true},
      {"component": "numericGrade","fieldKey": "grade","targetAliases": ["grade","numericGrade","professionalGrade","finalGrade"],"candidateAliases": ["grade","numericGrade","professionalGrade","finalGrade"],"rowAliases": ["numericGrade","grade"]},
      {"component": "gradingCompany","fieldKey": "certificationCompany","targetAliases": ["certificationCompany","gradingCompany","grader"],"candidateAliases": ["certificationCompany","gradingCompany","grader"],"rowAliases": ["gradingCompany","certificationCompany","grader"]},
      {"component": "signature","fieldKey": "signature","targetAliases": ["signature","signed","isSigned"],"candidateAliases": ["signature","signed","isSigned"],"rowAliases": ["signature"]},
      {"component": "condition","fieldKey": "condition","targetAliases": ["condition"],"candidateAliases": ["condition","mediaCondition"],"rowAliases": ["condition","mediaCondition"]},
      {"component": "isGraded","fieldKey": "isGraded","targetAliases": ["isGraded","graded","gradingStatus","gradingState"],"candidateAliases": ["isGraded","graded","gradingStatus","gradingState"],"rowAliases": ["isGraded","graded","gradingStatus","gradingState"]},
    ],
  },
  "music": {
    "native": [
      {"component": "artist","fieldKey": "artist","targetAliases": ["artist","performer","artistName"],"candidateAliases": ["artist","performer","artistName"],"rowAliases": ["artist","performer","artistName"]},
      {"component": "releaseTitle","fieldKey": "releaseTitle","targetAliases": ["releaseTitle","album","albumTitle"],"candidateAliases": ["releaseTitle","album","albumTitle"],"rowAliases": ["releaseTitle","album","albumTitle"],"titleFallback": true},
      {"component": "format","fieldKey": "format","targetAliases": ["format"],"candidateAliases": ["itemType","format","productType"],"rowAliases": ["format"]},
      {"component": "recordLabel","fieldKey": "recordLabel","targetAliases": ["recordLabel"],"candidateAliases": ["recordLabel","label"],"rowAliases": ["recordLabel","label"]},
      {"component": "catalogNumber","fieldKey": "catalogNumber","targetAliases": ["catalogNumber"],"candidateAliases": ["catalogNumber","catalogNo","catNo"],"rowAliases": ["catalogNumber","catalogNo","catNo"]},
      {"component": "releaseYear","fieldKey": "releaseYear","targetAliases": ["releaseYear","year"],"candidateAliases": ["releaseYear","year"],"rowAliases": ["releaseYear","year"]},
      {"component": "country","fieldKey": "country","targetAliases": ["country","countryOfRelease"],"candidateAliases": ["country","countryOfRelease","pressingCountry"],"rowAliases": ["country","countryOfRelease","pressingCountry"]},
      {"component": "edition","fieldKey": "edition","targetAliases": ["edition","variant","pressingDetails"],"candidateAliases": ["edition","variant","pressing","pressingDetails"],"rowAliases": ["edition","variant","pressing"]},
      {"component": "packagingIncluded","fieldKey": "packagingIncluded","targetAliases": ["packagingIncluded"],"candidateAliases": ["packagingIncluded","originalPackaging"],"rowAliases": ["packagingIncluded","originalPackaging"]},
      {"component": "gradingCompany","fieldKey": "certificationCompany","targetAliases": ["certificationCompany","gradingCompany","grader","customGradingCompany","customCertificationCompany","otherGradingCompany"],"candidateAliases": ["certificationCompany","gradingCompany","grader"],"rowAliases": ["gradingCompany","certificationCompany","grader","customGradingCompany","customCertificationCompany","otherGradingCompany"]},
      {"component": "grade","fieldKey": "grade","targetAliases": ["grade","numericGrade","finalGrade","professionalGrade"],"candidateAliases": ["grade","numericGrade","finalGrade","professionalGrade"],"rowAliases": ["grade"]},
      {"component": "isGraded","fieldKey": "isGraded","targetAliases": ["isGraded","graded","gradingStatus","gradingState"],"candidateAliases": ["isGraded","graded","gradingStatus","gradingState"],"rowAliases": ["isGraded","graded","gradingStatus","gradingState"]},
    ],
  },
  "autographs": {
    "signed_item": [
      {"component": "signer","fieldKey": "signer","targetAliases": ["signer"],"candidateAliases": ["signer","autographSigner"],"rowAliases": ["signer","autographSigner"]},
      {"component": "signedItemType","fieldKey": "signedItemType","targetAliases": ["signedItemType"],"candidateAliases": ["signedItemType","autographItemType","itemType","productType","form"],"rowAliases": ["signedItemType","autographItemType","productType","form"]},
      {"component": "autographCategory","fieldKey": "autographCategory","targetAliases": ["autographCategory","signatureCategory"],"candidateAliases": ["autographCategory","category","sport","entertainmentType"],"rowAliases": ["autographCategory","signatureCategory","sport","entertainmentType"]},
      {"component": "authenticated","fieldKey": "authenticationIncluded","targetAliases": ["authenticationIncluded","authenticated","authenticationStatus","isAuthenticated"],"candidateAliases": ["authenticationIncluded","authenticated","authenticationStatus","isAuthenticated"],"rowAliases": ["authenticated","authenticationIncluded","authenticationStatus","isAuthenticated"]},
      {"component": "authenticationCompany","fieldKey": "authenticationCompany","targetAliases": ["authenticationCompany","customAuthenticationCompany","certificationCompany"],"candidateAliases": ["authenticationCompany","customAuthenticationCompany","certificationCompany","authenticator","gradingCompany"],"rowAliases": ["authenticationCompany","customAuthenticationCompany","certificationCompany","authenticator","gradingCompany"]},
      {"component": "inscription","fieldKey": "inscription","targetAliases": ["inscription","inscriptionText","inscriptionPresent","personalization"],"candidateAliases": ["inscription","inscriptionText","inscriptionPresent","personalization"],"rowAliases": ["inscription","inscriptionText","inscriptionPresent","personalization"]},
    ],
  },
  "disney_pins": {
    "individual_pin": [
      {"component": "pinName","fieldKey": "pinName","targetAliases": ["pinName","name"],"candidateAliases": ["pinName"],"rowAliases": ["pinName"],"titleFallback": true},
      {"component": "character","fieldKey": "character","targetAliases": ["character"],"candidateAliases": ["character","characters"],"rowAliases": ["character","characters"]},
      {"component": "series","fieldKey": "series","targetAliases": ["series"],"candidateAliases": ["series"],"rowAliases": ["series"]},
      {"component": "year","fieldKey": "year","targetAliases": ["year"],"candidateAliases": ["year"],"rowAliases": ["year"]},
      {"component": "pinTradingEvent","fieldKey": "pinTradingEvent","targetAliases": ["pinTradingEvent"],"candidateAliases": ["pinTradingEvent","event"],"rowAliases": ["pinTradingEvent","event"]},
      {"component": "limitedEdition","fieldKey": "limitedEdition","targetAliases": ["limitedEdition"],"candidateAliases": ["limitedEdition"],"rowAliases": ["limitedEdition"]},
      {"component": "openEdition","fieldKey": "openEdition","targetAliases": ["openEdition"],"candidateAliases": ["openEdition"],"rowAliases": ["openEdition"]},
      {"component": "artistProof","fieldKey": "artistProof","targetAliases": ["artistProof"],"candidateAliases": ["artistProof"],"rowAliases": ["artistProof"]},
      {"component": "preProduction","fieldKey": "preProduction","targetAliases": ["preProduction"],"candidateAliases": ["preProduction"],"rowAliases": ["preProduction"]},
      {"component": "backstampInformation","fieldKey": "backstampInformation","targetAliases": ["backstampInformation"],"candidateAliases": ["backstampInformation","backstamp"],"rowAliases": ["backstampInformation","backstamp"]},
    ],
    "pin_set": [
      {"component": "setName","fieldKey": "setName","targetAliases": ["setName","name"],"candidateAliases": ["setName"],"rowAliases": ["setName"],"titleFallback": true},
      {"component": "completeSet","fieldKey": "completeSet","targetAliases": ["completeSet"],"candidateAliases": ["completeSet"],"rowAliases": ["completeSet"]},
      {"component": "numberOfPins","fieldKey": "numberOfPins","targetAliases": ["numberOfPins"],"candidateAliases": ["numberOfPins","pinCount","quantity"],"rowAliases": ["numberOfPins","pinCount"]},
      {"component": "series","fieldKey": "series","targetAliases": ["series"],"candidateAliases": ["series"],"rowAliases": ["series"]},
      {"component": "charactersIncluded","fieldKey": "charactersIncluded","targetAliases": ["charactersIncluded"],"candidateAliases": ["charactersIncluded","characters","character"],"rowAliases": ["charactersIncluded","characters","character"]},
      {"component": "limitedEdition","fieldKey": "limitedEdition","targetAliases": ["limitedEdition"],"candidateAliases": ["limitedEdition"],"rowAliases": ["limitedEdition"]},
      {"component": "missingPins","fieldKey": "missingPins","targetAliases": ["missingPins"],"candidateAliases": ["missingPins","missing"],"rowAliases": ["missingPins","missing"]},
    ],
  },
  "comics": {
    "single_comic": [
      {"component": "comicTitle","fieldKey": "comicTitle","targetAliases": ["comicTitle","series","details.title"],"candidateAliases": ["comicTitle","series"],"rowAliases": ["comicTitle","series","details.title","target listing title fallback"],"titleFallback": true},
      {"component": "issueNumber","fieldKey": "issueNumber","targetAliases": ["issueNumber","issueNo","number"],"candidateAliases": ["issueNumber","issueNo","number"],"rowAliases": ["issueNumber","issueNo","number"]},
      {"component": "grade","fieldKey": "grade","targetAliases": ["grade","numericGrade","finalGrade","professionalGrade"],"candidateAliases": ["grade","numericGrade","finalGrade","professionalGrade"],"rowAliases": ["grade"]},
      {"component": "gradingCompany","fieldKey": "certificationCompany","targetAliases": ["gradingCompany","certificationCompany","grader"],"candidateAliases": ["gradingCompany","certificationCompany","grader"],"rowAliases": ["gradingCompany","certificationCompany","grader"]},
      {"component": "variant","fieldKey": "variant","targetAliases": ["variantDescription","variantCover","variant"],"candidateAliases": ["variantDescription","variantCover","variant"],"rowAliases": ["variant","variantDescription","variantCover"]},
      {"component": "publisher","fieldKey": "publisher","targetAliases": ["publisher"],"candidateAliases": ["publisher"],"rowAliases": ["publisher"]},
      {"component": "publicationYear","fieldKey": "publicationYear","targetAliases": ["publicationYear","year"],"candidateAliases": ["publicationYear","year"],"rowAliases": ["publicationYear","year"]},
      {"component": "distributionType","fieldKey": "distributionType","targetAliases": ["distributionType"],"candidateAliases": ["distributionType"],"rowAliases": ["distributionType"]},
      {"component": "printing","fieldKey": "printing","targetAliases": ["printing"],"candidateAliases": ["printing"],"rowAliases": ["printing"]},
      {"component": "facsimile","fieldKey": "facsimile","targetAliases": ["facsimile","original"],"candidateAliases": ["facsimile"],"rowAliases": ["facsimile","original"]},
      {"component": "signed","fieldKey": "signed","targetAliases": ["signed"],"candidateAliases": ["signed"],"rowAliases": ["signed"]},
      {"component": "signatures","fieldKey": "signatures","targetAliases": ["signatures","signers","signatureNames"],"candidateAliases": ["signatures","signedBy","signers","signatureNames","signer"],"rowAliases": ["signatures","signedBy","signers","signatureNames"]},
      {"component": "isGraded","fieldKey": "isGraded","targetAliases": ["isGraded","graded","gradingStatus","gradingState"],"candidateAliases": ["isGraded","graded","gradingStatus","gradingState"],"rowAliases": ["isGraded","graded","gradingStatus","gradingState"]},
    ],
    "original_art": [
      {"component": "artistName","fieldKey": "artistName","targetAliases": ["artistName","artist","creator"],"candidateAliases": ["artistName","artist","creator"],"rowAliases": ["artistName","artist","creator"]},
      {"component": "artworkTitleCharacter","fieldKey": "artworkTitleCharacter","targetAliases": ["artworkTitle","character","artworkTitleCharacter"],"candidateAliases": ["artworkTitle","character","artworkTitleCharacter"],"rowAliases": ["artworkTitleCharacter","artworkTitle","character"]},
      {"component": "artType","fieldKey": "artType","targetAliases": ["artType"],"candidateAliases": ["artType"],"rowAliases": ["artType"]},
      {"component": "comicTitle","fieldKey": "comicTitle","targetAliases": ["coverSketchComicTitle","comicTitle","series","comicSeries"],"candidateAliases": ["coverSketchComicTitle","comicTitle","series","comicSeries"],"rowAliases": ["comicTitle","coverSketchComicTitle","series","comicSeries"]},
      {"component": "issueNumber","fieldKey": "issueNumber","targetAliases": ["coverSketchIssueNumber","issueNumber","issueNo","number"],"candidateAliases": ["coverSketchIssueNumber","issueNumber","issueNo","number"],"rowAliases": ["issueNumber","coverSketchIssueNumber","issueNo","number"]},
      {"component": "publisher","fieldKey": "publisher","targetAliases": ["publisher"],"candidateAliases": ["publisher"],"rowAliases": ["publisher"]},
    ],
  },
  "movies": {
    "individual_movie": [
      {"component": "movieTitle","fieldKey": "movieTitle","targetAliases": ["title","movieTitle"],"candidateAliases": ["title","movieTitle"],"rowAliases": ["movieTitle"],"titleFallback": true},
      {"component": "format","fieldKey": "format","targetAliases": ["format"],"candidateAliases": ["format","mediaFormat"],"rowAliases": ["format","mediaFormat"]},
      {"component": "edition","fieldKey": "edition","targetAliases": ["edition"],"candidateAliases": ["edition","releaseType"],"rowAliases": ["edition","releaseType"]},
      {"component": "sealed","fieldKey": "sealed","targetAliases": ["sealed","sealedStatus"],"candidateAliases": ["sealed","sealedStatus","packaging"],"rowAliases": ["sealed","sealedStatus","packaging"]},
      {"component": "isGraded","fieldKey": "isGraded","targetAliases": ["isGraded","graded"],"candidateAliases": ["isGraded","graded","gradingStatus","gradingState"],"rowAliases": ["isGraded","graded","gradingStatus","gradingState"]},
      {"component": "releaseYear","fieldKey": "releaseYear","targetAliases": ["releaseYear","year"],"candidateAliases": ["releaseYear","year"],"rowAliases": ["releaseYear","year"]},
      {"component": "region","fieldKey": "region","targetAliases": ["region"],"candidateAliases": ["region","regionCode"],"rowAliases": ["region","regionCode"]},
      {"component": "gradingCompany","fieldKey": "certificationCompany","targetAliases": ["certificationCompany","gradingCompany","grader"],"candidateAliases": ["certificationCompany","gradingCompany","grader"],"rowAliases": ["gradingCompany","certificationCompany","top-level target metadata certificationCompany","grader"]},
      {"component": "grade","fieldKey": "grade","targetAliases": ["grade","numericGrade","professionalGrade","finalGrade"],"candidateAliases": ["grade","numericGrade","professionalGrade","finalGrade"],"rowAliases": ["grade","top-level target metadata grade","grade; current structured grade convenience recovery from numericGrade/finalGrade/professionalGrade"]},
    ],
    "box_set": [
      {"component": "boxSetName","fieldKey": "boxSetName","targetAliases": ["boxSetName","title"],"candidateAliases": ["boxSetName","title","seriesName"],"rowAliases": ["boxSetName","seriesName"],"titleFallback": true},
      {"component": "format","fieldKey": "format","targetAliases": ["format"],"candidateAliases": ["format","mediaFormat"],"rowAliases": ["format","mediaFormat"]},
      {"component": "edition","fieldKey": "edition","targetAliases": ["edition"],"candidateAliases": ["edition","releaseType"],"rowAliases": ["edition","releaseType"]},
      {"component": "sealed","fieldKey": "sealed","targetAliases": ["sealed","sealedStatus"],"candidateAliases": ["sealed","sealedStatus","packaging"],"rowAliases": ["sealed","sealedStatus","packaging"]},
      {"component": "isGraded","fieldKey": "isGraded","targetAliases": ["isGraded","graded"],"candidateAliases": ["isGraded","graded","gradingStatus","gradingState"],"rowAliases": ["isGraded","graded","gradingStatus","gradingState"]},
      {"component": "numberOfMovies","fieldKey": "numberOfMovies","targetAliases": ["numberOfMovies","movieCount"],"candidateAliases": ["numberOfMovies","movieCount"],"rowAliases": ["numberOfMovies","movieCount"]},
      {"component": "gradingDetails","fieldKey": "gradingDetails","targetAliases": [],"candidateAliases": ["grade","numericGrade","professionalGrade","finalGrade","certificationCompany","gradingCompany","grader"],"rowAliases": ["gradingDetails"]},
    ],
  },
  "sports_cards": {
    "set": [
      {"component": "setName","fieldKey": "setName","targetAliases": ["setName","series","cardSet"],"candidateAliases": ["setName","series","cardSet"],"rowAliases": ["setName","series","cardSet"]},
      {"component": "year","fieldKey": "year","targetAliases": ["year","releaseYear","issueYear"],"candidateAliases": ["year","releaseYear","issueYear"],"rowAliases": ["year","releaseYear","issueYear"]},
      {"component": "manufacturer","fieldKey": "manufacturer","targetAliases": ["manufacturer","customManufacturer","brand"],"candidateAliases": ["manufacturer","brand","maker"],"rowAliases": ["manufacturer","customManufacturer","brand","maker"]},
      {"component": "setType","fieldKey": "setType","targetAliases": ["setType"],"candidateAliases": ["setType"],"rowAliases": ["setType"]},
      {"component": "missingCards","fieldKey": "missingCards","targetAliases": ["missingCards"],"candidateAliases": ["missingCards"],"rowAliases": ["missingCards"]},
      {"component": "factorySealed","fieldKey": "factorySealed","targetAliases": ["factorySealed"],"candidateAliases": ["factorySealed","sealedStatus","sealed"],"rowAliases": ["factorySealed","sealedStatus","sealed"]},
      {"component": "sport","fieldKey": "sport","targetAliases": ["sport"],"candidateAliases": ["sport"],"rowAliases": ["sport"]},
    ],
    "single_card": [
      {"component": "player","fieldKey": "player","targetAliases": ["player","athlete","subject"],"candidateAliases": ["player","athlete","subject","playerName","athleteName"],"rowAliases": ["player","athlete","subject","playerName","athleteName"]},
      {"component": "year","fieldKey": "year","targetAliases": ["year","releaseYear","issueYear"],"candidateAliases": ["year","releaseYear","issueYear"],"rowAliases": ["year","releaseYear","issueYear"]},
      {"component": "manufacturerOrSet","fieldKey": "manufacturerOrSet","targetAliases": ["manufacturer","customManufacturer","brand","setName","series","cardSet"],"candidateAliases": ["manufacturer","brand","maker","setName","series","cardSet"],"rowAliases": ["manufacturerOrSet"]},
      {"component": "cardNumber","fieldKey": "cardNumber","targetAliases": ["cardNumber","cardNo","number"],"candidateAliases": ["cardNumber","cardNo","number"],"rowAliases": ["cardNumber","cardNo","number"]},
      {"component": "gradingCompany","fieldKey": "certificationCompany","targetAliases": ["certificationCompany","gradingCompany","grader","customGradingCompany"],"candidateAliases": ["certificationCompany","gradingCompany","grader","customGradingCompany"],"rowAliases": ["gradingCompany","certificationCompany","grader","customGradingCompany"]},
      {"component": "grade","fieldKey": "grade","targetAliases": ["grade"],"candidateAliases": ["grade","numericGrade","professionalGrade","finalGrade"],"rowAliases": ["grade"]},
      {"component": "singleCardForm","fieldKey": "itemType","targetAliases": ["itemType"],"candidateAliases": ["itemType","productType","form","saleForm"],"rowAliases": ["singleCardForm","itemType","productType","form","saleForm"]},
      {"component": "rookieStatus","fieldKey": "rookieCard","targetAliases": ["rookieCard","rookieStatus"],"candidateAliases": ["rookieCard","rookieStatus"],"rowAliases": ["rookieStatus","rookieCard"]},
      {"component": "autographStatus","fieldKey": "autograph","targetAliases": ["autograph","isAutographed","autographStatus"],"candidateAliases": ["autograph","isAutographed","autographStatus"],"rowAliases": ["autographStatus","autograph","isAutographed"]},
      {"component": "relicStatus","fieldKey": "relicMemorabilia","targetAliases": ["relicMemorabilia","relic","memorabilia","relicStatus"],"candidateAliases": ["relicMemorabilia","relic","memorabilia","relicStatus"],"rowAliases": ["relicStatus","relicMemorabilia","relic","memorabilia"]},
      {"component": "serialNumberedStatus","fieldKey": "serialNumbered","targetAliases": ["serialNumbered","isSerialNumbered","serialNumberedStatus","serialNumber","printRun"],"candidateAliases": ["serialNumbered","isSerialNumbered","serialNumberedStatus","serialNumber","printRun"],"rowAliases": ["serialNumberedStatus","serialNumbered","isSerialNumbered","serialNumber","printRun"]},
      {"component": "isGraded","fieldKey": "isGraded","targetAliases": ["isGraded","graded","gradingStatus","gradingState"],"candidateAliases": ["isGraded","graded","gradingStatus","gradingState"],"rowAliases": ["isGraded","graded","gradingStatus","gradingState"]},
    ],
    "unopened_product": [
      {"component": "productName","fieldKey": "productName","targetAliases": ["productName","productTitle","name","itemName"],"candidateAliases": [],"rowAliases": ["productName"]},
      {"component": "productFormat","fieldKey": "productFormat","targetAliases": ["productFormat"],"candidateAliases": ["productFormat","format"],"rowAliases": ["productFormat"]},
      {"component": "productType","fieldKey": "productType","targetAliases": ["productType","customProductType"],"candidateAliases": ["productType","customProductType"],"rowAliases": ["productType","customProductType"]},
      {"component": "manufacturerOrSet","fieldKey": "manufacturerOrSet","targetAliases": ["manufacturer","customManufacturer","brand","setName","series","cardSet"],"candidateAliases": ["manufacturer","brand","maker","setName","series","cardSet"],"rowAliases": ["manufacturerOrSet"]},
      {"component": "year","fieldKey": "year","targetAliases": ["year","releaseYear","issueYear"],"candidateAliases": ["year","releaseYear","issueYear"],"rowAliases": ["year","releaseYear","issueYear"]},
      {"component": "authenticationCompany","fieldKey": "authenticationCompany","targetAliases": ["authenticationCompany","customAuthenticationCompany"],"candidateAliases": ["authenticationCompany","customAuthenticationCompany"],"rowAliases": ["authenticationCompany","customAuthenticationCompany"]},
      {"component": "factorySealed","fieldKey": "factorySealed","targetAliases": ["factorySealed"],"candidateAliases": ["factorySealed","sealedStatus","sealed"],"rowAliases": ["factorySealed","sealedStatus","sealed"]},
      {"component": "fromASealedCase","fieldKey": "fromASealedCase","targetAliases": ["fromASealedCase"],"candidateAliases": ["fromASealedCase"],"rowAliases": ["fromASealedCase"]},
    ],
  },
  "stamps": {
    "single": [
      {"component": "scottNumber","fieldKey": "scottNumber","targetAliases": ["scottNumber","catalogNumber","catalogNo"],"candidateAliases": ["scottNumber","catalogNumber","catalogNo"],"rowAliases": ["scottNumber","catalogNumber","catalogNo"]},
      {"component": "country","fieldKey": "country","targetAliases": ["country","issuingCountry"],"candidateAliases": ["country","issuingCountry"],"rowAliases": ["country","issuingCountry"]},
      {"component": "year","fieldKey": "year","targetAliases": ["year","issueYear"],"candidateAliases": ["year","issueYear"],"rowAliases": ["year","issueYear"]},
      {"component": "denomination","fieldKey": "denomination","targetAliases": ["denomination","faceValue"],"candidateAliases": ["denomination","faceValue"],"rowAliases": ["denomination","faceValue"]},
      {"component": "mintOrUsed","fieldKey": "mintOrUsed","targetAliases": ["mintOrUsed"],"candidateAliases": ["mintOrUsed","status"],"rowAliases": ["mintOrUsed","status"]},
      {"component": "hingeStatus","fieldKey": "hingeStatus","targetAliases": ["hinged","hingeStatus"],"candidateAliases": ["hinged","hingeStatus"],"rowAliases": ["hingeStatus","hinged"]},
      {"component": "gumType","fieldKey": "gum","targetAliases": ["gum","gumType","gumCondition"],"candidateAliases": ["gum","gumType","gumCondition"],"rowAliases": ["gumType","gum","gumCondition"]},
      {"component": "perforation","fieldKey": "perforation","targetAliases": ["perforation"],"candidateAliases": ["perforation"],"rowAliases": ["perforation"]},
      {"component": "watermark","fieldKey": "watermark","targetAliases": ["watermark"],"candidateAliases": ["watermark"],"rowAliases": ["watermark"]},
      {"component": "overprintSurcharge","fieldKey": "overprintSurcharge","targetAliases": ["overprintSurcharge","overprint"],"candidateAliases": ["overprintSurcharge","overprint"],"rowAliases": ["overprintSurcharge","overprint"]},
      {"component": "format","fieldKey": "format","targetAliases": ["format"],"candidateAliases": ["format"],"rowAliases": ["format"]},
      {"component": "titleOverlap","fieldKey": "titleOverlap","targetAliases": ["titleOverlap"],"candidateAliases": ["titleOverlap"],"rowAliases": ["titleOverlap"]},
    ],
    "set": [
      {"component": "scottNumber","fieldKey": "scottNumber","targetAliases": ["scottNumber","catalogNumber","catalogNo"],"candidateAliases": ["scottNumber","catalogNumber","catalogNo"],"rowAliases": ["scottNumber","catalogNumber","catalogNo"]},
      {"component": "country","fieldKey": "country","targetAliases": ["country","issuingCountry"],"candidateAliases": ["country","issuingCountry"],"rowAliases": ["country","issuingCountry"]},
      {"component": "year","fieldKey": "year","targetAliases": ["year","issueYear"],"candidateAliases": ["year","issueYear"],"rowAliases": ["year","issueYear"]},
      {"component": "denomination","fieldKey": "denomination","targetAliases": ["denomination","faceValue"],"candidateAliases": ["denomination","faceValue"],"rowAliases": ["denomination","faceValue"]},
      {"component": "mintOrUsed","fieldKey": "mintOrUsed","targetAliases": ["mintOrUsed"],"candidateAliases": ["mintOrUsed","status"],"rowAliases": ["mintOrUsed","status"]},
      {"component": "hingeStatus","fieldKey": "hingeStatus","targetAliases": ["hinged","hingeStatus"],"candidateAliases": ["hinged","hingeStatus"],"rowAliases": ["hingeStatus","hinged"]},
      {"component": "gumType","fieldKey": "gumType","targetAliases": ["gum","gumType","gumCondition"],"candidateAliases": ["gum","gumType","gumCondition"],"rowAliases": ["gumType","gum","gumCondition"]},
      {"component": "perforation","fieldKey": "perforation","targetAliases": ["perforation"],"candidateAliases": ["perforation"],"rowAliases": ["perforation"]},
      {"component": "watermark","fieldKey": "watermark","targetAliases": ["watermark"],"candidateAliases": ["watermark"],"rowAliases": ["watermark"]},
      {"component": "overprintSurcharge","fieldKey": "overprintSurcharge","targetAliases": ["overprintSurcharge","overprint"],"candidateAliases": ["overprintSurcharge","overprint"],"rowAliases": ["overprintSurcharge","overprint"]},
      {"component": "setName","fieldKey": "setNameDescription","targetAliases": ["setNameDescription","setName","series"],"candidateAliases": ["setNameDescription","setName","series"],"rowAliases": ["setName","setNameDescription","series"]},
      {"component": "sheetType","fieldKey": "sheetType","targetAliases": ["sheetType","format"],"candidateAliases": ["sheetType","format"],"rowAliases": ["sheetType"]},
      {"component": "numberOfStamps","fieldKey": "numberOfStamps","targetAliases": ["numberOfStamps","quantity"],"candidateAliases": ["numberOfStamps","stampCount","quantity"],"rowAliases": ["numberOfStamps","stampCount"]},
      {"component": "format","fieldKey": "format","targetAliases": ["format"],"candidateAliases": ["format"],"rowAliases": ["format"]},
      {"component": "grade","fieldKey": "grade","targetAliases": ["grade"],"candidateAliases": ["grade","numericGrade","finalGrade","professionalGrade"],"rowAliases": ["grade"]},
      {"component": "gradingCompany","fieldKey": "certificationCompany","targetAliases": ["certificationCompany"],"candidateAliases": ["certificationCompany","gradingCompany","grader"],"rowAliases": ["gradingCompany","certificationCompany","grader"]},
      {"component": "isGraded","fieldKey": "isGraded","targetAliases": ["isGraded"],"candidateAliases": ["isGraded","graded","gradingStatus","gradingState"],"rowAliases": ["isGraded","graded","gradingStatus","gradingState"]},
      {"component": "titleOverlap","fieldKey": "titleOverlap","targetAliases": ["titleOverlap"],"candidateAliases": ["titleOverlap"],"rowAliases": ["titleOverlap"]},
    ],
    "stamp_block": [
      {"component": "titleOverlap","fieldKey": "titleOverlap","targetAliases": ["title"],"candidateAliases": [],"rowAliases": ["titleOverlap","titleOverlap"]},
      {"component": "grade","fieldKey": "grade","targetAliases": ["grade"],"candidateAliases": ["grade","numericGrade","finalGrade","professionalGrade"],"rowAliases": ["grade","grade"]},
      {"component": "gradingCompany","fieldKey": "certificationCompany","targetAliases": ["certificationCompany","gradingCompany","grader"],"candidateAliases": ["certificationCompany","gradingCompany","grader"],"rowAliases": ["gradingCompany","certificationCompany"]},
    ],
  },
};
const key = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
export function metadataOwners(category: string, itemType: string): readonly MetadataOwner[] {
  return OWNERS[category]?.[itemType] ?? [];
}
export function metadataOwnerForField(category: string, itemType: string, field: string): MetadataOwner | undefined {
  const normalized = key(field);
  return metadataOwners(category, itemType).find(owner => owner.rowAliases.some(alias => key(alias) === normalized));
}
/** Read original observations only in the already accepted bounded wrappers.
 * Never traverses transport signatures, awards, comparisons, or provider receipts.
 * Titles are presentation channels and are not structured observations.
 */
export type MetadataOwnerObservation = { field: string; value: string; path: string };
export function metadataOwnerObservations(input: unknown, aliases: readonly string[], allowTitle = false): MetadataOwnerObservation[] {
  const wanted = new Set(aliases.filter(alias => allowTitle || !['title', 'name', 'productName'].includes(alias)).map(key));
  const wrappers = new Set(['normalizedStructuredMetadata','structuredMetadata','soldCompsMetadata','fullItemDetails','itemDetails','item_details','details','itemSpecifics','item_specifics','localizedAspects','specifics','aspects','metadata','rawMetadata'].map(key));
  const observations: MetadataOwnerObservation[] = [];
  const seen = new WeakSet<object>(); let remaining = 2048;
  const add = (field: string, value: unknown, path: string) => {
    if (!wanted.has(key(field))) return;
    for (const scalar of (Array.isArray(value) ? value.slice(0,256) : [value])) {
      if (scalar == null || !['string','number','boolean'].includes(typeof scalar)) continue;
      const text = String(scalar).trim();
      if (text.length > 200000 || !text || /^(?:unknown|n\/?a|not applicable)$/i.test(text)) continue;
      observations.push({field,value:text,path});
    }
  };
  const visit = (value: unknown, path: string, depth: number): void => {
    if (depth > 6 || remaining-- <= 0) return;
    if (typeof value === 'string') {
      if (value.length > 200000 || !/^\s*[\[{]/.test(value)) return;
      try { visit(JSON.parse(value),path,depth+1); } catch { /* invalid wrapper */ }
      return;
    }
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) { value.slice(0,256).forEach((child,index)=>visit(child,`${path}[${index}]`,depth+1)); return; }
    const entries = Object.entries(value).slice(0,512);
    const named = entries.find(([field])=>['name','key','label','propertyname'].includes(key(field)))?.[1];
    if (typeof named === 'string' && wanted.has(key(named))) {
      for (const [field,child] of entries) if (['value','values','propertyvalue'].includes(key(field))) add(named,child,`${path}.${named}.${field}`);
    } else for (const [field,child] of entries) add(field,child,path ? `${path}.${field}` : field);
    for (const [field,child] of entries) if (wrappers.has(key(field))) visit(child,path ? `${path}.${field}` : field,depth+1);
  };
  visit(input,'',0);
  return aliases.flatMap(alias=>observations.filter(observation=>key(observation.field)===key(alias)));
}
