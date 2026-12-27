export function explicitMemory(text){
 if(/(?:不要|别|不用|不必|无需|暂时不).{0,8}(?:记住|保存|记下来|记录)/.test(text))return null;
 const match=text.match(/^(?:(?:助手|朋友|朋友)[，,\s]*)?(?:(?:请|帮我|麻烦你|请帮我)\s*)?(?:记住|记一下|记下来|保存(?:到(?:长期)?记忆(?:库)?)?|记到(?:长期)?记忆(?:库)?)(?:一下)?[：:,，\s]*(.*)$/s);
 if(!match||/^(?:设置|文件|图片|代码|聊天记录)/.test(match[1]))return null;
 const content=match[1].trim();return {content,valid:content.length>=3&&content.length<=2000&&!/^(?:这(?:个|些)?|刚才的?|上面(?:的)?内容|它)[。！!]*$/.test(content)};
}
