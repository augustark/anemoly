// Word for word from Project Gutenberg's copies of two public-domain translations, with "--" set as a dash:
// Epictetus, Enchiridion, by Thomas Wentworth Higginson, https://www.gutenberg.org/ebooks/45109
// Marcus Aurelius, Meditations, by George Long, https://www.gutenberg.org/ebooks/15877
const ENCHIRIDION = [
  ['1', 'There are things which are within our power, and there are things which are beyond our power. Within our power are opinion, aim, desire, aversion, and, in one word, whatever affairs are our own. Beyond our power are body, property, reputation, office, and, in one word, whatever are not properly our own affairs.'],
  ['5', 'Men are disturbed not by things, but by the views which they take of things.'],
  ['8', 'Demand not that events should happen as you wish; but wish them to happen as they do happen, and you will go on well.'],
  ['9', 'Sickness is an impediment to the body, but not to the will unless itself pleases. Lameness is an impediment to the leg, but not to the will; and say this to yourself with regard to everything that happens. For you will find it to be an impediment to something else, but not truly to yourself.'],
  ['10', 'Upon every accident, remember to turn toward yourself and inquire what faculty you have for its use.'],
  ['12', 'Begin therefore with little things. Is a little oil spilled or a little wine stolen? Say to yourself, “This is the price paid for peace and tranquillity; and nothing is to be had for nothing.”'],
  ['13', 'If you would improve, be content to be thought foolish and dull with regard to externals.'],
  ['14', 'A man’s master is he who is able to confer or remove whatever that man seeks or shuns.'],
  ['15', 'Remember that you must behave as at a banquet. Is anything brought round to you? Put out your hand and take a moderate share. Does it pass by you? Do not stop it. Is it not yet come? Do not yearn in desire toward it, but wait till it reaches you.'],
  ['17', 'For this is your business—to act well the given part, but to choose it belongs to another.'],
  ['19', 'You can be unconquerable if you enter into no combat in which it is not in your own power to conquer.'],
  ['20', 'When, therefore, anyone provokes you, be assured that it is your own opinion which provokes you. Try, therefore, in the first place, not to be bewildered by appearances. For if you once gain time and respite, you will more easily command yourself.'],
  ['23', 'Be content, then, in everything, with being a philosopher; and if you wish to seem so likewise to anyone, appear so to yourself, and it will suffice you.'],
  ['28', 'If a person had delivered up your body to some passer-by, you would certainly be angry. And do you feel no shame in delivering up your own mind to any reviler, to be disconcerted and confounded?'],
  ['33', 'Begin by prescribing to yourself some character and demeanor, such as you may preserve both alone and in company.'],
  ['33', 'If anyone tells you that a certain person speaks ill of you, do not make excuses about what is said of you, but answer: “He was ignorant of my other faults, else he would not have mentioned these alone.”'],
  ['35', 'When you do anything from a clear judgment that it ought to be done, never shrink from being seen to do it, even though the world should misunderstand it; for if you are not acting rightly, shun the action itself; if you are, why fear those who wrongly censure you?'],
  ['37', 'If you have assumed any character beyond your strength, you have both demeaned yourself ill in that and quitted one which you might have supported.'],
  ['38', 'As in walking you take care not to tread upon a nail, or turn your foot, so likewise take care not to hurt the ruling faculty of your mind.'],
  ['43', 'Everything has two handles: one by which it may be borne, another by which it cannot.'],
  ['45', 'Does anyone bathe hastily? Do not say that he does it ill, but hastily. Does anyone drink much wine? Do not say that he does ill, but that he drinks a great deal. For unless you perfectly understand his motives, how should you know if he acts ill?'],
  ['46', 'Never proclaim yourself a philosopher, nor make much talk among the ignorant about your principles, but show them by actions.'],
  ['50', 'Whatever rules you have adopted, abide by them as laws, and as if you would be impious to transgress them; and do not regard what anyone says of you, for this, after all, is no concern of yours.'],
];

const MEDITATIONS = [
  ['2.8', 'Through not observing what is in the mind of another a man has seldom been seen to be unhappy; but those who do not observe the movements of their own minds must of necessity be unhappy.'],
  ['4.2', 'Let no act be done without a purpose, nor otherwise than according to the perfect principles of art.'],
  ['4.7', 'Take away thy opinion, and then there is taken away the complaint, "I have been harmed." Take away the complaint, "I have been harmed," and the harm is taken away.'],
  ['4.8', 'That which does not make a man worse than he was, also does not make his life worse, nor does it harm him either from without or from within.'],
  ['4.11', 'Do not have such an opinion of things as he has who does thee wrong, or such as he wishes thee to have, but look at them as they are in truth.'],
  ['4.17', 'Do not act as if thou wert going to live ten thousand years. Death hangs over thee. While thou livest, while it is in thy power, be good.'],
  ['4.25', 'Try how the life of the good man suits thee, the life of him who is satisfied with his portion out of the whole, and satisfied with his own just acts and benevolent disposition.'],
  ['4.35', 'Everything is only for a day, both that which remembers and that which is remembered.'],
  ['4.42', 'It is no evil for things to undergo change, and no good for things to subsist in consequence of change.'],
  ['4.43', 'Time is like a river made up of the events which happen, and a violent stream; for as soon as a thing has been seen, it is carried away, and another comes in its place, and this will be carried away too.'],
  ['4.49', 'Be like the promontory against which the waves continually break, but it stands firm and tames the fury of the water around it.'],
  ['5.2', 'How easy it is to repel and to wipe away every impression which is troublesome or unsuitable, and immediately to be in all tranquillity.'],
  ['5.18', 'Nothing happens to any man which he is not formed by nature to bear.'],
  ['5.25', 'Does another do me wrong? Let him look to it. He has his own disposition, his own activity. I now have what the universal nature now wills me to have; and I do what my nature now wills me to do.'],
  ['6.3', 'Look within. Let neither the peculiar quality of anything nor its value escape thee.'],
  ['6.11', 'When thou hast been compelled by circumstances to be disturbed in a manner, quickly return to thyself, and do not continue out of tune longer than the compulsion lasts; for thou wilt have more mastery over the harmony by continually recurring to it.'],
  ['6.19', 'If a thing is difficult to be accomplished by thyself, do not think that it is impossible for man: but if anything is possible for man and conformable to his nature, think that this can be attained by thyself too.'],
  ['6.21', 'If any man is able to convince me and show me that I do not think or act right, I will gladly change; for I seek the truth, by which no man was ever injured. But he is injured who abides in his error and ignorance.'],
  ['6.52', 'It is in our power to have no opinion about a thing, and not to be disturbed in our soul; for things themselves have no natural power to form our judgments.'],
  ['6.53', "Accustom thyself to attend carefully to what is said by another, and as much as it is possible, be in the speaker's mind."],
  ['6.54', 'That which is not good for the swarm, neither is it good for the bee.'],
  ['7.7', 'Be not ashamed to be helped; for it is thy business to do thy duty like a soldier in the assault on a town. How then, if being lame thou canst not mount up on the battlements alone, but with the help of another it is possible?'],
  ['7.8', 'Let not future things disturb thee, for thou wilt come to them, if it shall be necessary, having with thee the same reason which now thou usest for present things.'],
  ['7.15', 'Whatever any one does or says, I must be good; just as if the gold, or the emerald, or the purple, were always saying this. Whatever any one does or says, I must be emerald and keep my color.'],
  ['7.28', 'Retire into thyself. The rational principle which rules has this nature, that it is content with itself when it does what is just, and so secures tranquillity.'],
  ['7.54', 'Everywhere and at all times it is in thy power piously to acquiesce in thy present condition, and to behave, justly to those who are about thee, and to exert thy skill upon thy present thoughts, that nothing shall steal into them without being well examined.'],
  ['7.57', 'Love that only which happens to thee and is spun with the thread of thy destiny. For what is more suitable?'],
  ['7.59', 'Look within. Within is the fountain of good, and it will ever bubble up, if thou wilt ever dig.'],
  ['7.61', "The art of life is more like the wrestler's art than the dancer's, in respect of this, that it should stand ready and firm to meet onsets which are sudden and unexpected."],
  ['7.69', 'The perfection of moral character consists in this, in passing every day as the last, and in being neither violently excited nor torpid nor playing the hypocrite.'],
  ['7.71', "It is a ridiculous thing for a man not to fly from his own badness, which is indeed possible, but to fly from other men's badness, which is impossible."],
  ['7.73', 'When thou hast done a good act and another has received it, why dost thou still look for a third thing besides these, as fools do, either to have the reputation of having done a good act or to obtain a return?'],
  ['7.74', 'No man is tired of receiving what is useful. But it is useful to act according to nature. Do not then be tired of receiving what is useful by doing it to others.'],
  ['8.16', 'Remember that to change thy opinion and to follow him who corrects thy error is as consistent with freedom as it is to persist in thy error.'],
  ['8.22', 'Attend to the matter which is before thee, whether it is an opinion or an act or a word.'],
  ['8.42', 'It is not fit that I should give myself pain, for I have never intentionally given pain even to another.'],
  ['8.51', 'Neither in thy actions be sluggish nor in thy conversation without method, nor wandering in thy thoughts, nor let there be in thy soul inward contention nor external effusion, nor in life be so busy as to have no leisure.'],
  ['8.59', 'Men exist for the sake of one another. Teach them then, or bear with them.'],
  ['9.5', 'He often acts unjustly who does not do a certain thing; not only he who does a certain thing.'],
  ['9.13', 'To-day I have got out of all trouble, or rather I have cast out all trouble, for it was not outside, but within and in my opinions.'],
  ['9.38', 'If a man has done wrong the harm is his own. But perhaps he has not done wrong.'],
  ['10.4', 'If a man is mistaken, instruct him kindly and show him his error. But if thou art not able, blame thyself, or blame not even thyself.'],
  ['10.16', 'No longer talk at all about the kind of man that a good man ought to be, but be such.'],
  ['10.37', 'Accustom thyself as much as possible on the occasion of anything being done by any person to inquire with thyself, For what object is this man doing this? But begin with thyself, and examine thyself first.'],
  ['11.7', 'How plain does it appear that there is not another condition of life so well suited for philosophizing as this in which thou now happenest to be.'],
  ['11.29', 'Neither in writing nor in reading wilt thou be able to lay down rules for others before thou shalt have first learned to obey rules thyself. Much more is this so in life.'],
];

const cite = (work, passages) => passages.map(([section, text]) => ({ text, source: `${work} ${section}` }));

const DAY_MS = 86_400_000;

const EPICTETUS = cite('Epictetus, Enchiridion', ENCHIRIDION);
const MARCUS = cite('Marcus Aurelius, Meditations', MEDITATIONS);

// The shorter list is spread through the longer one, so neither author comes many days in a row.
export const PASSAGES = [...EPICTETUS, ...MARCUS]
  .map((passage, index) => ({
    passage,
    place: index < EPICTETUS.length ? (index + 0.5) / EPICTETUS.length : (index - EPICTETUS.length + 0.5) / MARCUS.length,
  }))
  .sort((a, b) => a.place - b.place)
  .map(({ passage }) => passage);

// at() wraps the negative remainder of days before 1970, which a running address accepts.
export const passageOn = (date) => PASSAGES.at((Date.parse(date) / DAY_MS) % PASSAGES.length);
